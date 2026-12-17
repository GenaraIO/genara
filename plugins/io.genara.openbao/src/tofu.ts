import type { Graph } from '@genara-io/plugin-sdk';
import { listReadPaths, type SecretPaths } from './secret-paths.js';

/**
 * Secret intents translated into every end at once: the KV path, the read policy, the Kubernetes
 * auth role — and, through the shared derivation, the chart's ExternalSecret entry and the service's
 * env var name.
 *
 * plugins/META-TEMPLATE.md §3 quotes the failure surface verbatim from the configuration it is
 * modelled on: "the KV field name MUST equal the env var name equals the services[].secrets
 * entry". A triple name match that nothing checked, and which surfaced only on a live cluster as
 * CreateContainerConfigError. Here all three come from one function — `keyOf` in
 * dem SDK (graph.ts) — so the mismatch is not guarded against, it is unexpressible.
 */

export const STATE_ROOT = 'deployment-config/state';
export const DECLARATION_PATH = `${STATE_ROOT}/service-secrets.json`;

/** The declaration io.genara.auth-guard also writes into, so a later plugin can add a key. */
export type SecretDeclaration = Record<string, { namespace: string; keys: string[]; readPaths?: string[] }>;

/** The pseudo service the registry pull secret hangs on: role and KV path the chart's SecretStore names. */
export const REGISTRY_PULL = 'registry-pull';

export const declarationOf = (graph: Graph, registryPull = false, paths: SecretPaths = {}): SecretDeclaration => {
  const declared: SecretDeclaration = Object.fromEntries(
    graph.workloads
      .filter((workload) => workload.secrets.length > 0 || workload.secretFiles.length > 0)
      // A file variable's KV property is its file name; a person supplies the content through secret_values.
      // A secret read from another path is not generated here, the platform owns it; the role may read that path.
      .map((workload) => {
        const own = workload.secrets.filter((secret) => paths[workload.name]?.[secret] === undefined);
        const readPaths = listReadPaths(paths, workload.name);
        return [
          workload.name,
          { namespace: graph.namespace, keys: [...own, ...workload.secretFiles.map((file) => file.fileName)], ...(readPaths.length === 0 ? {} : { readPaths }) },
        ];
      }),
  );
  if (registryPull) declared[REGISTRY_PULL] = { namespace: graph.namespace, keys: ['dockerconfigjson'] };
  return declared;
};

export const OPENBAO_TF = `# ---------------------------------------------------------------------------
#  Per service: a read policy scoped to exactly its own KV path, a Kubernetes auth role bound to
#  exactly its service account, and the KV entry itself. Least privilege is the default here, not
#  an option: a role sees one path.
#
#  The service list is READ FROM JSON rather than written as HCL, and that is deliberate. Later
#  plugins add keys to it (io.genara.auth-guard adds its token verification key), and a JSON file
#  can be merged key by key; an HCL map would have to be edited as text.
# ---------------------------------------------------------------------------

locals {
  service_secrets = jsondecode(file("\${path.module}/service-secrets.json"))

  # Flattened to one entry per (service, key) — the shape for_each needs for the value resources.
  secret_fields = merge([
    for service, config in local.service_secrets : {
      for key in config.keys :
      "\${service}/\${key}" => { service = service, key = key }
    }
  ]...)
}

resource "vault_policy" "service" {
  for_each = local.service_secrets

  name = each.key
  # KV v2 keeps data under <mount>/data/... — a policy on the bare path grants nothing and fails
  # in a way that looks like a missing secret rather than a missing permission.
  policy = <<-EOT
    path "secret/data/backend/\${each.key}" {
      capabilities = ["read"]
    }
    path "secret/data/backend/\${each.key}/*" {
      capabilities = ["read"]
    }
    %{ for path in try(each.value.readPaths, []) ~}
    path "secret/data/\${path}" {
      capabilities = ["read"]
    }
    %{ endfor ~}
  EOT
}

resource "vault_kubernetes_auth_backend_role" "service" {
  for_each = local.service_secrets

  backend                          = "kubernetes"
  role_name                        = each.key
  bound_service_account_names      = [each.key]
  bound_service_account_namespaces = [each.value.namespace]
  token_policies                   = [vault_policy.service[each.key].name]
  token_ttl                        = 3600
}

# A generated value PER DECLARED FIELD. Without this the KV entry would exist but be empty, the
# secret operator would report "cannot find secret data for key", and the pod would hang in
# CreateContainerConfigError — a failure three layers away from its cause.
#
# Internal secrets need no human: they are random by nature. Stable in state, so an apply does not
# rotate them. special=false keeps them safe inside connection strings and URLs.
resource "random_password" "generated" {
  for_each = local.secret_fields

  length  = 32
  special = false
}

variable "secret_values" {
  description = "Externally supplied values, keyed by service then field. Anything absent is generated."
  type        = map(map(string))
  sensitive   = true
  default     = {}
}

locals {
  # Explicit value wins; otherwise the generated one. So secret_values may stay empty and the
  # workloads still start — there is no such thing as an empty KV entry here.
  service_kv = {
    for service, config in local.service_secrets :
    service => {
      for key in config.keys :
      key => lookup(
        lookup(var.secret_values, service, {}),
        key,
        random_password.generated["\${service}/\${key}"].result
      )
    }
  }
}

resource "vault_kv_secret_v2" "service" {
  for_each = local.service_secrets

  mount = "secret"
  name  = "backend/\${each.key}"
  # The PROPERTY NAMES in here are the env var names the workload receives, and the same strings
  # the chart's ExternalSecret asks for. One derivation, three ends.
  data_json = jsonencode(local.service_kv[each.key])
}
`;

export const OPENBAO_VARIABLES_TF = `# The token reaches the provider through the environment (VAULT_TOKEN or ~/.vault-token), not
# through a variable — so it is never persisted in state by this configuration.
#
# The KV mount and the Kubernetes auth backend are expected to EXIST already; they belong to the
# platform's own root. Creating them here would give one object two owners.
variable "openbao_address" {
  description = "https URL of the OpenBao instance holding this project's secrets."
  type        = string
}
`;

export const OPENBAO_PROVIDERS_TF = `# No dedicated OpenBao provider exists on either registry. OpenBao is a Vault-API-compatible fork,
# so the vault provider is used against it and the resource types stay vault_* — that is the
# provider's naming, not a statement about which server is running.
provider "vault" {
  address = var.openbao_address
}
`;

/**
 * The provider entry that has to go INTO an existing required_providers block.
 *
 * Measured against OpenTofu v1.12.3: a second `required_providers` block in the same module is a
 * hard error — "A module may have only one required providers configuration". The documentation
 * does not state this either way, which is why it was measured rather than assumed.
 */
export const VAULT_PROVIDER_ENTRY = `    vault = {
      # OpenBao is Vault-API compatible; there is no openbao provider on either registry.
      source  = "hashicorp/vault"
      version = "~> 5.10"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
`;

export const STANDALONE_VERSIONS_TF = `terraform {
  required_version = ">= 1.11.0"

  required_providers {
${VAULT_PROVIDER_ENTRY}  }
}
`;

// Secrets another tree owns: this root only reads them, so a person or another root has to put the value there.
const buildExternalPaths = (paths: SecretPaths): string => {
  const lines = Object.keys(paths)
    .sort()
    .flatMap((service) => Object.keys(paths[service]!).sort().map((env) => `- \`secret/${paths[service]![env]!.remoteKey}\` property \`${paths[service]![env]!.remoteProperty}\` — ${service} reads ${env} from here; this root never writes it`));
  return lines.length === 0 ? '' : `\n\nRead from another tree (option secretPaths):\n\n${lines.join('\n')}`;
};

export const CHECKLIST_ENTRY = (graph: Graph, registryPull = false, paths: SecretPaths = {}): string => `
## Secrets (io.genara.openbao)

| Seed | Destination | Why no code can produce it |
| --- | --- | --- |
| unseal shares / recovery keys | held by people, never a file | \`operator init\` and unseal are never unattended, not even from a provisioner |
| the transit root token | the operator's hands | while it exists the supported path is a re-issue, not break-glass |
| \`openbao_address\` | \`TF_VAR_openbao_address\` | a cluster fact |
| externally-owned secret values | \`TF_VAR_secret_values\` | a third-party key has no generator; anything left out is generated instead. A file variable (a PEM) is such a value: set \`secret_values.<service>.<file name>\` |
${registryPull ? '| \`registry-pull/dockerconfigjson\` | \`TF_VAR_secret_values\` | a registry login has no generator; a generated value would be a pull secret that logs in nowhere |\n' : ''}
### KV paths address STATE

${
  Object.keys(declarationOf(graph, registryPull, paths)).length === 0
    ? '_No service in this specification declares a secret._'
    : Object.entries(declarationOf(graph, registryPull, paths))
        .map(([service, config]) => `- \`secret/backend/${service}\` — ${config.keys.join(', ') || 'no generated key'}`)
        .join('\n')
}${buildExternalPaths(paths)}

If a service or a secret disappears from the specification, the KV path is **not** deleted. A
deleted secret is not regenerable, and the generator cannot know whether the value in it mattered.
It becomes an orphan that a person decides about — the same trade the chart makes for databases.

Renaming a service in the specification does not move its KV path. The new name gets a new,
empty path; the old one keeps the values. That is a migration, not a rename.
`;
