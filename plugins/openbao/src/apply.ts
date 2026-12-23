import { buildGraph, definePlugin, keyOf, mergeConfig, type PluginContext, type Workload } from '@genara-io/plugin-sdk';
import {
  REGISTRY_PULL_TEMPLATE,
  REGISTRY_PULL_YAML,
  SECRET_VALUES,
  SECRET_VALUES_YAML,
  SECRETS_TEMPLATE,
  SECRETS_YAML,
  type DeliveryMode,
} from './chart.js';
import {
  CHECKLIST_ENTRY,
  declarationOf,
  DECLARATION_PATH,
  OPENBAO_PROVIDERS_TF,
  OPENBAO_TF,
  OPENBAO_VARIABLES_TF,
  STANDALONE_VERSIONS_TF,
  STATE_ROOT,
  VAULT_PROVIDER_ENTRY,
} from './tofu.js';
import { parseSecretPaths, type SecretPaths } from './secret-paths.js';

export { declarationOf, DECLARATION_PATH, STATE_ROOT } from './tofu.js';
export { keyOf };

const OPENTOFU = 'genara/opentofu';
const HELM_CHART = 'genara/helm';

// Whether genara/opentofu writes the state root this plugin extends: its forge part, on unless switched off.
function readForgeEnabled(ctx: PluginContext): boolean {
  const info = ctx.plugins.get(OPENTOFU);
  if (!info) return false;
  const reference = ((ctx.specData.plugins ?? []) as { id: string; configuration?: unknown }[]).find(
    (entry) => entry.id === OPENTOFU || entry.id === info.artifactId,
  );
  return mergeConfig(info.manifest, reference?.configuration as never).options.forge !== false;
}

// The service's own setting first, then the project-wide option, then env.
function deliveryModeOf(ctx: PluginContext): (workload: Workload) => DeliveryMode {
  const asMode = (value: unknown): DeliveryMode | undefined => (value === 'env' || value === 'file' ? value : undefined);
  return (workload) =>
    asMode(ctx.serviceConfig[workload.serviceId]?.options.delivery) ?? asMode(ctx.config.options.delivery) ?? 'env';
}

/**
 * Adds the provider entries to the required_providers block that is already there, rather than
 * bringing a second `terraform` block. Measured, not assumed: OpenTofu v1.12.3 rejects a second
 * one outright ("A module may have only one required providers configuration"), and the
 * documentation is silent on it.
 *
 * Idempotent by the provider name, so a second run adds nothing.
 */
export function withVaultProvider(versions: string): string {
  if (versions.includes('hashicorp/vault')) return versions;

  const anchor = versions.indexOf('required_providers {');
  if (anchor === -1) return versions;

  const insertAt = versions.indexOf('\n', anchor) + 1;
  return versions.slice(0, insertAt) + VAULT_PROVIDER_ENTRY + versions.slice(insertAt);
}

async function writeDeclaration(ctx: PluginContext, graph: ReturnType<typeof buildGraph>, registryPull: boolean, paths: SecretPaths): Promise<void> {
  const declaration = declarationOf(graph, registryPull, paths);
  await ctx.workspace.write(DECLARATION_PATH, `${JSON.stringify(declaration, null, 2)}\n`);
}

export default definePlugin({
  async apply(ctx) {
    const graph = buildGraph(ctx);
    if (graph.workloads.length === 0) {
      ctx.log('info', 'no services in the specification — no secrets to wire');
      return;
    }

    const registryPull = ctx.config.options.registryPull === true;
    // The pull secret is a pseudo service in the KV declaration: a workload of that name would share its role and path.
    if (registryPull && graph.workloads.some((workload) => workload.name === 'registry-pull')) {
      throw new Error('a service is named registry-pull, the name of the pull secret this plugin delivers — rename it');
    }
    const optionPaths = ctx.config.options.secretPaths;
    const paths = parseSecretPaths(Array.isArray(optionPaths) ? optionPaths.map(String) : [], graph);
    await writeDeclaration(ctx, graph, registryPull, paths);

    // The chart names the keys (workloads[].secrets); the delivery is this plugin's: the ESO wiring
    // and the per-workload mode.
    if (ctx.plugins.has(HELM_CHART)) {
      await ctx.workspace.write(SECRETS_TEMPLATE, SECRETS_YAML);
      await ctx.workspace.write(SECRET_VALUES, SECRET_VALUES_YAML(graph, deliveryModeOf(ctx), registryPull, paths));
      if (registryPull) await ctx.workspace.write(REGISTRY_PULL_TEMPLATE, REGISTRY_PULL_YAML);
    }

    await ctx.workspace.write(`${STATE_ROOT}/openbao.tf`, OPENBAO_TF);
    await ctx.workspace.write(`${STATE_ROOT}/openbao-variables.tf`, OPENBAO_VARIABLES_TF);
    await ctx.workspace.write(`${STATE_ROOT}/openbao-providers.tf`, OPENBAO_PROVIDERS_TF);

    // With the forge part of genara/opentofu the state root already has a versions.tf, and
    // it may hold only one required_providers block — so this extends it. Without it the
    // root is ours alone and gets its own.
    const versionsPath = `${STATE_ROOT}/versions.tf`;
    const versions = await ctx.workspace.read(versionsPath);
    if (versions === null) {
      if (readForgeEnabled(ctx)) {
        throw new Error(`${OPENTOFU} writes the forge root but left no ${versionsPath} to extend`);
      }
      await ctx.workspace.write(versionsPath, STANDALONE_VERSIONS_TF);
    } else {
      const extended = withVaultProvider(versions);
      if (extended !== versions) await ctx.workspace.write(versionsPath, extended);
    }

    // One checklist for the state root, appended to rather than replaced: two checklists is how
    // one of them stops being read.
    const checklistPath = `${STATE_ROOT}/GENESIS-CHECKLISTE.md`;
    const existing = await ctx.workspace.read(checklistPath);
    const entry = CHECKLIST_ENTRY(graph, registryPull, paths);
    // Matched without the plugin's name: this file is written once, and its heading read io.genara.openbao until 2026-12.
    if (existing === null) {
      await ctx.workspace.write(
        checklistPath,
        `# Genesis checklist — state root\n\nValues this configuration NAMES and cannot produce.\n${entry}`,
      );
    } else if (!existing.includes('## Secrets (')) {
      await ctx.workspace.write(checklistPath, existing + entry);
    }

    for (const workload of graph.workloads) {
      if (workload.secrets.length === 0) continue;
      ctx.log(
        'info',
        `${workload.name}: ${workload.secrets.join(', ')} — KV property, env var and chart entry are the same strings`,
      );
    }
  },
});
