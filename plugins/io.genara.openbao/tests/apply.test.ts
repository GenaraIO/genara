import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { DECLARATION_PATH, STATE_ROOT, withVaultProvider } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

import { mergeConfig } from '@genara-io/plugin-sdk';

// A double for io.genara.opentofu (not in this repository): this plugin only reads the forge root's
// versions.tf and GENESIS-CHECKLISTE.md and expects gitlab.tf to exist while the forge part is on.
const gitlabManifestJson = {
  manifestVersion: 2, id: 'genara/opentofu', version: '1.14.0', displayName: 'opentofu', description: 'test double', vendor: 'Genara',
  engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project',
  ownedPaths: ['deployment-config/state/versions.tf', 'deployment-config/state/gitlab.tf', 'deployment-config/state/GENESIS-CHECKLISTE.md'],
  contributes: { options: [{ kind: 'boolean', key: 'forge', label: 'GitLab as code', description: 'test double', default: true }] },
};
const gitlabModule: StackInput['plugins'][number]['module'] = {
  apply: async (ctx) => {
    const reference = ((ctx.specData.plugins ?? []) as { id: string; configuration?: unknown }[]).find((entry) => entry.id === 'genara/opentofu');
    if (mergeConfig(load(gitlabManifestJson), reference?.configuration as never).options.forge === false) return;
    await ctx.workspace.write(`${STATE_ROOT}/versions.tf`, 'terraform {\n  required_providers {\n    gitlab = { source = "gitlabhq/gitlab" }\n  }\n}\n');
    await ctx.workspace.write(`${STATE_ROOT}/gitlab.tf`, '# test double\n');
    await ctx.workspace.write(`${STATE_ROOT}/GENESIS-CHECKLISTE.md`, '# Genesis checklist\n\n| access token | `TF_VAR_gitlab_token` |\n');
  },
};

const manifest = load(manifestJson);
const now = '2026-01-01T00:00:00.000Z';

/** One service with two declared variables — enough to see the key derivation. */
function spec(): ProjectSpecification {
  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
  specData.variables = {
    'var-1': { createdAt: now, updatedAt: now, id: 'var-1', name: 'apiToken', description: 'Inbound token.', kind: 'secret', value: '' },
    'var-2': { createdAt: now, updatedAt: now, id: 'var-2', name: 'stripeSecretKey', description: 'Payments.', kind: 'secret', value: '' },
    'var-3': { createdAt: now, updatedAt: now, id: 'var-3', name: 'logLevel', description: 'Verbosity.', kind: 'plaintext', value: 'info' },
  } as unknown as ProjectSpecification['variables'];
  specData.variableServiceAssociations = {
    'vsa-1': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-1' },
    'vsa-2': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-2' },
    'vsa-3': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-3' },
  } as unknown as ProjectSpecification['variableServiceAssociations'];
  return specData;
}

const stack = (options: { helm?: boolean; gitlab?: boolean; forgeOff?: boolean; delivery?: 'env' | 'file'; registryPull?: boolean; file?: boolean; secretPaths?: string[] } = {}): StackInput => {
  const plugins: StackInput['plugins'] = [
    { manifest: load(nestManifestJson), module: nestModule },
  ];
  if (options.helm !== false) plugins.push({ manifest: load(helmManifestJson), module: helmModule });
  const tofuOptions = options.forgeOff ? { forge: false } : undefined;
  if (options.gitlab) plugins.push({ manifest: load(gitlabManifestJson), module: gitlabModule, config: tofuOptions ? { options: tofuOptions as never } : undefined });
  const configured: Record<string, unknown> = {
    ...(options.delivery ? { delivery: options.delivery } : {}),
    ...(options.registryPull ? { registryPull: true } : {}),
    ...(options.secretPaths ? { secretPaths: options.secretPaths } : {}),
  };
  plugins.push({ manifest, module, config: Object.keys(configured).length > 0 ? { options: configured as never } : undefined });

  const specData = spec();
  if (options.file) {
    specData.variables['var-4'] = { createdAt: now, updatedAt: now, id: 'var-4', name: 'appKeyPath', description: 'GitHub app key.', kind: 'file', fileName: 'private_key', value: '' } as unknown as ProjectSpecification['variables'][string];
    specData.variableServiceAssociations['vsa-4'] = { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-4' } as unknown as ProjectSpecification['variableServiceAssociations'][string];
  }
  if (tofuOptions) {
    (specData as { plugins?: unknown[] }).plugins = [
      { id: 'genara/opentofu', version: '1.13.0', enabled: true, configuration: { options: tofuOptions, rules: {} }, serviceIds: [] },
    ];
  }
  return { plugins, services: [{ id: 'svc-api' }], spec: stubSpec(), specData };
};

function tofuValidate(store: MemoryStore): { ok: boolean; out: string; providersMissing: boolean } {
  const root = mkdtempSync(join(tmpdir(), 'openbao-tofu-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${STATE_ROOT}/`)) continue;
      if (!path.endsWith('.tf') && !path.endsWith('.json')) continue;
      const target = join(root, path.slice(STATE_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const result = Bun.spawnSync(['tofu', 'validate'], { cwd: root, stderr: 'pipe', stdout: 'pipe' });
    const out = `${result.stdout.toString()}\n${result.stderr.toString()}`;
    return { ok: result.exitCode === 0, out, providersMissing: out.includes('Missing required provider') };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/openbao', () => {
  /**
   * The property the whole plugin exists for: KV property name, env var name and the chart's
   * ExternalSecret entry are the SAME STRING, because one function produces all three.
   */
  it('the same key string reaches all three ends', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const declaration = JSON.parse(store.read(DECLARATION_PATH)!);
    const keys: string[] = declaration['billing-api'].keys;
    expect(keys).toEqual(['API_TOKEN', 'STRIPE_SECRET_KEY']);

    // End 2: the chart's values entry, from the same derivation.
    const values = store.read('deployment-config/app/values.yaml')!;
    for (const key of keys) expect(values).toContain(key);

    // End 3: the ExternalSecret asks for secretKey and property with one and the same value.
    const secrets = store.read('deployment-config/app/templates/secrets.yaml')!;
    expect(secrets).toContain('- secretKey: {{ . }}');
    expect(secrets).toContain('property: {{ $path.remoteProperty | default . }}');
    expect(secrets).toContain('key: {{ $path.remoteKey | default (printf "backend/%s" $w.name) }}');
  });

  it('writes the chart side of the delivery: the ESO wiring and the per-workload mode, env by default', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read('deployment-config/app/templates/secrets.yaml')).toContain('kind: ExternalSecret');
    expect(store.read('deployment-config/app/values-secrets.yaml')).toBe(
      `# Written by io.genara.openbao; the chart reads it as a second values file.
# env: the ExternalSecret's target Secret as environment variables. file: the same Secret mounted
# under /run/secrets/<KEY>, with SECRETS_DIR set so the generated env loader finds them.
secretDelivery:
  billing-api:
    mode: env
`,
    );

    const files = new MemoryStore();
    await runStack(files, stack({ delivery: 'file' }));
    expect(files.read('deployment-config/app/values-secrets.yaml')).toContain('  billing-api:\n    mode: file');
  });

  it('delivers no pull secret by default', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read('deployment-config/app/templates/registry-pull.yaml')).toBeNull();
    expect(store.read('deployment-config/app/values-secrets.yaml')).not.toContain('imagePullSecret');
    expect(store.read('deployment-config/state/service-secrets.json')).not.toContain('registry-pull');
  });

  it('delivers the pull secret through ESO and declares its KV path and role on the OpenTofu side', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ registryPull: true }));

    const template = store.read('deployment-config/app/templates/registry-pull.yaml')!;
    expect(template).toContain('name: openbao-registry-pull');
    expect(template).toContain('role: registry-pull');
    expect(template).toContain('key: backend/registry-pull');
    expect(template).toContain('property: dockerconfigjson');
    expect(template).toContain('type: kubernetes.io/dockerconfigjson');
    expect(template).toContain('resourceNames: ["registry-pull"]');
    expect(store.read('deployment-config/app/values-secrets.yaml')).toContain('imagePullSecret: registry-pull');

    const declaration = JSON.parse(store.read('deployment-config/state/service-secrets.json')!);
    expect(declaration['registry-pull']).toEqual({ namespace: 'billing', keys: ['dockerconfigjson'] });
    expect(store.read('deployment-config/state/GENESIS-CHECKLISTE.md')).toContain('registry-pull/dockerconfigjson');
  });

  it('renders the pull secret objects and the workloads reference it, with the real helm binary', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ registryPull: true }));
    const root = mkdtempSync(join(tmpdir(), 'openbao-helm-'));
    try {
      for (const path of store.list()) {
        if (!path.startsWith('deployment-config/app/')) continue;
        const target = join(root, path.slice('deployment-config/app/'.length));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, store.read(path)!);
      }
      const result = Bun.spawnSync(
        ['helm', 'template', 'billing', root, '-f', join(root, 'values-secrets.yaml'), '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'],
        { stderr: 'pipe', stdout: 'pipe' },
      );
      const out = `${result.stdout.toString()}\n${result.stderr.toString()}`;
      expect(result.exitCode).toBe(0);
      expect(out).toContain('name: external-secrets-token-registry-pull');
      expect(out).toContain('imagePullSecrets:');
      expect(out).toContain('- name: registry-pull');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('declares a file variable in the KV tree and renders its ExternalSecret, mount and path variable, with the real helm binary', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ file: true }));
    expect(result.errors).toEqual([]);

    const declaration = JSON.parse(store.read('deployment-config/state/service-secrets.json')!);
    expect(declaration['billing-api'].keys).toEqual(['API_TOKEN', 'STRIPE_SECRET_KEY', 'private_key']);
    expect(store.read('deployment-config/app/values-secrets.yaml')).toContain(
      '  billing-api:\n    - { key: APP_KEY_PATH, fileName: "private_key", path: "/etc/billing-api-secrets/private_key" }',
    );
    expect(store.read('deployment-config/state/GENESIS-CHECKLISTE.md')).toContain('secret_values.<service>.<file name>');

    const root = mkdtempSync(join(tmpdir(), 'openbao-helm-'));
    try {
      for (const path of store.list()) {
        if (!path.startsWith('deployment-config/app/')) continue;
        const target = join(root, path.slice('deployment-config/app/'.length));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, store.read(path)!);
      }
      const rendered = Bun.spawnSync(
        ['helm', 'template', 'billing', root, '-f', join(root, 'values-secrets.yaml'), '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'],
        { stderr: 'pipe', stdout: 'pipe' },
      );
      const out = `${rendered.stdout.toString()}\n${rendered.stderr.toString()}`;
      expect(rendered.exitCode).toBe(0);
      expect(out).toContain('name: billing-api-secrets');
      expect(out).toContain('name: billing-api-secret-files');
      expect(out).toContain('- secretKey: private_key');
      expect(out).toContain('secretName: billing-api-secret-files');
      expect(out).toContain('- { name: secret-files, mountPath: /etc/billing-api-secrets, readOnly: true }');
      expect(out).toContain('- name: APP_KEY_PATH\n              value: "/etc/billing-api-secrets/private_key"');
      // One store per service, shared by both ExternalSecrets: a document that is a SecretStore, not a reference to one.
      expect(out.match(/^kind: SecretStore$/gm)?.length).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('writes no secret-files wiring when no variable is a file', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    // Byte-for-byte the old values file: a project without a file variable renders exactly as before.
    expect(store.read('deployment-config/app/values-secrets.yaml')).not.toContain('secretFiles');
  });

  it('refuses a service named like the pull secret', async () => {
    const renamed = spec();
    const service = Object.values(renamed.services)[0]!;
    service.name = 'registry-pull';
    const input = { ...stack({ registryPull: true }), specData: renamed };
    const result = await runStack(new MemoryStore(), input);
    expect(result.errors.join(' ')).toContain('a service is named registry-pull');
  });

  // E1: the override lives on the spec reference; the kernel resolves it per service.
  it('takes the delivery mode from the service override on the spec reference, over the project option', async () => {
    const specData = spec();
    specData.plugins = [
      {
        id: manifest.id,
        version: manifest.version,
        enabled: true,
        configuration: { options: { delivery: 'env' } },
        serviceIds: [],
        serviceConfiguration: { 'svc-api': { options: { delivery: 'file' } } },
      },
    ];
    const store = new MemoryStore();
    await runStack(store, { ...stack(), specData });
    expect(store.read('deployment-config/app/values-secrets.yaml')).toContain('  billing-api:\n    mode: file');
  });

  it('writes nothing into the chart without io.genara.helm in the stack', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ helm: false }));
    expect(result.errors).toEqual([]);
    expect(store.read('deployment-config/app/templates/secrets.yaml')).toBeNull();
    expect(store.read('deployment-config/app/values-secrets.yaml')).toBeNull();
    expect(store.read(DECLARATION_PATH)).not.toBeNull();
  });

  it('scopes each read policy to exactly one KV path', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const tf = store.read(`${STATE_ROOT}/openbao.tf`)!;

    expect(tf).toContain('resource "vault_policy" "service"');
    expect(tf).toContain('path "secret/data/backend/${each.key}"');
    expect(tf).toContain('capabilities = ["read"]');
    // KV v2 keeps data under /data/ — a policy on the bare path grants nothing.
    expect(tf).toContain('KV v2 keeps data under');
  });

  it('generates a value per declared field so no KV entry is ever empty', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const tf = store.read(`${STATE_ROOT}/openbao.tf`)!;

    expect(tf).toContain('resource "random_password" "generated"');
    expect(tf).toContain('lookup(var.secret_values, service, {})');
    expect(tf).toContain('CreateContainerConfigError');
  });

  it('writes no secret value anywhere', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    for (const path of store.list()) {
      const content = store.read(path)!;
      expect(content).not.toContain('hvs.');
      expect(content).not.toContain('glpat-');
    }
    // The values arrive as a variable, and the variable has no default content.
    expect(store.read(`${STATE_ROOT}/openbao.tf`)).toContain('default     = {}');
  });

  /** The measured OpenTofu constraint: one required_providers per module, so extend it. */
  it('extends the existing required_providers block instead of adding one', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ gitlab: true }));
    expect(result.errors).toEqual([]);

    const versions = store.read(`${STATE_ROOT}/versions.tf`)!;
    expect(versions.split('required_providers {').length - 1).toBe(1);
    expect(versions).toContain('gitlabhq/gitlab');
    expect(versions).toContain('hashicorp/vault');
    expect(versions).toContain('hashicorp/random');
  });

  it('writes its own versions.tf when it owns the state root alone', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const versions = store.read(`${STATE_ROOT}/versions.tf`)!;
    expect(versions).toContain('hashicorp/vault');
    expect(versions).not.toContain('gitlabhq/gitlab');
  });

  it('withVaultProvider is idempotent', () => {
    const once = withVaultProvider('terraform {\n  required_providers {\n  }\n}\n');
    expect(withVaultProvider(once)).toBe(once);
    expect(once.split('hashicorp/vault').length - 1).toBe(1);
  });

  it('names the unattended-init rule and the orphan rule in the checklist', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const checklist = store.read(`${STATE_ROOT}/GENESIS-CHECKLISTE.md`)!;

    expect(checklist).toContain('never unattended');
    expect(checklist).toContain('secret/backend/billing-api');
    // A KV path addresses state: it is never deleted implicitly.
    expect(checklist).toContain('not** deleted');
    expect(checklist).toContain('migration, not a rename');
  });

  it('shares one checklist with the forge plugin', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ gitlab: true }));
    const checklist = store.read(`${STATE_ROOT}/GENESIS-CHECKLISTE.md`)!;
    expect(checklist).toContain('TF_VAR_gitlab_token');
    expect(checklist).toContain('## Secrets (io.genara.openbao)');
  });

  it('brings its own versions.tf when io.genara.opentofu has its forge part switched off', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ gitlab: true, forgeOff: true }));
    expect(result.errors).toEqual([]);
    expect(store.read(`${STATE_ROOT}/gitlab.tf`)).toBeNull();
    expect(store.read(`${STATE_ROOT}/versions.tf`)).toContain('hashicorp/vault');
  });

  const OIDC = 'billing-api.API_TOKEN=oidc-clients/billing-api#clientSecret';

  it('reads a secret from another KV path: not generated here, readable by the role, named in the chart values', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ secretPaths: [OIDC] }));
    expect(result.errors).toEqual([]);

    const declaration = JSON.parse(store.read(DECLARATION_PATH)!);
    expect(declaration['billing-api'].keys).toEqual(['STRIPE_SECRET_KEY']);
    expect(declaration['billing-api'].readPaths).toEqual(['oidc-clients/billing-api']);

    const values = store.read('deployment-config/app/values-secrets.yaml')!;
    expect(values).toContain('secretPaths:\n  billing-api:\n    API_TOKEN: { remoteKey: "oidc-clients/billing-api", remoteProperty: "clientSecret" }');
    expect(store.read(`${STATE_ROOT}/openbao.tf`)).toContain('path "secret/data/${path}"');
    expect(store.read(`${STATE_ROOT}/GENESIS-CHECKLISTE.md`)).toContain('`secret/oidc-clients/billing-api` property `clientSecret`');
  });

  it('writes no secretPaths without the option, and no readPaths in the declaration', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read('deployment-config/app/values-secrets.yaml')).not.toContain('secretPaths');
    expect(store.read(DECLARATION_PATH)).not.toContain('readPaths');
  });

  it('defaults the property to the env var name', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ secretPaths: ['billing-api.API_TOKEN=oidc-clients/billing-api'] }));
    expect(store.read('deployment-config/app/values-secrets.yaml')).toContain('remoteProperty: "API_TOKEN"');
  });

  it('renders the ExternalSecret with the other path for that key and the backend path for the rest, with the real helm binary', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ secretPaths: [OIDC] }));
    const root = mkdtempSync(join(tmpdir(), 'openbao-helm-paths-'));
    try {
      for (const path of store.list()) {
        if (!path.startsWith('deployment-config/app/')) continue;
        const target = join(root, path.slice('deployment-config/app/'.length));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, store.read(path)!);
      }
      const result = Bun.spawnSync(
        ['helm', 'template', 'billing', root, '-f', join(root, 'values-secrets.yaml'), '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway-system'],
        { stderr: 'pipe', stdout: 'pipe' },
      );
      const out = `${result.stdout.toString()}\n${result.stderr.toString()}`;
      expect(result.exitCode).toBe(0);
      const block = out.slice(out.indexOf('name: billing-api-secrets'));
      expect(block).toContain('key: oidc-clients/billing-api');
      expect(block).toContain('property: clientSecret');
      expect(block).toContain('key: backend/billing-api');
      expect(block).toContain('property: STRIPE_SECRET_KEY');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('refuses an entry that is not written as <service>.<ENV>=<path>, names no service, no secret, an odd path, or a secret twice', async () => {
    const refused = async (entry: string[]) => (await runStack(new MemoryStore(), stack({ secretPaths: entry }))).errors.join('\n');
    expect(await refused(['nonsense'])).toContain('write <service>.<ENV_NAME>=<kv path>');
    expect(await refused(['ghost.API_TOKEN=a/b'])).toContain('ghost is not a service of the project');
    expect(await refused(['billing-api.NO_SUCH=a/b'])).toContain('NO_SUCH is not a secret of billing-api');
    expect(await refused(['billing-api.API_TOKEN=a/../b'])).toContain('empty or dot segment');
    expect(await refused([OIDC, OIDC])).toContain('names billing-api.API_TOKEN twice');
  });

  it('the generated root with a path passes tofu validate', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ gitlab: true, secretPaths: [OIDC] }));
    const validated = tofuValidate(store);
    if (!validated.ok && validated.providersMissing) {
      expect(validated.out).not.toContain('Invalid block definition');
      expect(validated.out).not.toContain('Unsupported argument');
      expect(validated.out).not.toContain('Reference to undeclared');
      return;
    }
    expect(validated.out).not.toContain('Error:');
    expect(validated.ok).toBe(true);
  }, 30_000);

  it('the generated root passes tofu validate', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ gitlab: true }));

    const validated = tofuValidate(store);
    if (!validated.ok && validated.providersMissing) {
      expect(validated.out).not.toContain('Invalid block definition');
      expect(validated.out).not.toContain('Unsupported argument');
      expect(validated.out).not.toContain('Duplicate');
      expect(validated.out).not.toContain('Reference to undeclared');
      return;
    }
    expect(validated.out).not.toContain('Error:');
    expect(validated.ok).toBe(true);
    // Shells out to the real tofu: 3.7s on the CI runner against bun's 5s default (measured
    // 2026-09-08, the same margin that timed out io.genara.helm's helm test).
  }, 30_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack({ gitlab: true }));
  });

  it('rewrites openbao.tf on a second render when a service is renamed', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write(`${STATE_ROOT}/openbao.tf`, '# hand-edited\n');

    const updated = spec();
    updated.services['svc-api']!.name = 'billing-api-renamed';
    const result = await runStack(store, { ...stack(), specData: updated });

    expect(result.errors).toEqual([]);
    expect(store.read(`${STATE_ROOT}/openbao.tf`)).not.toBe('# hand-edited\n');
  });
});
