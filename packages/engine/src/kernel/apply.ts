import type {
  ProjectSpecification,
  ProjectSpecificationAPI,
} from '@genara-io/model';
import type { AppliedPluginInfo, AppliedPlugins, PluginConfig, PluginContext, PluginWriteReport } from '@genara-io/plugin-sdk';
import type { PluginModule } from '@genara-io/plugin-sdk';
import { mergeConfig } from '@genara-io/plugin-sdk';
import type { PluginManifestV2 } from '@genara-io/plugin-sdk';
import { orderPlugins, validateStack, type ValidateContext } from './order.js';
import { MemoryStore } from './memory-store.js';
import { RecordingWorkspace } from './workspace.js';
import { matchesOwnedPath, strayPath } from './owned-paths.js';
import type { FileStore } from './file-store.js';
import { writeSpecSnapshot } from './spec-snapshot.js';

export type LoadedPlugin = {
  manifest: PluginManifestV2;
  module: PluginModule;
  /** The registry pin <namespaceId>/<name> of this plugin; the manifest id stays the path. */
  artifactId?: string;
  /** Explicit config for tests and local runs; a project's own lives in specData.plugins[]. */
  config?: Partial<PluginConfig>;
};

/** Whether a spec pin names this plugin: by its path (the manifest id) or by its registry pin (artifactId). */
export const isPinnedAs = (plugin: Pick<LoadedPlugin, 'manifest' | 'artifactId'>, id: string): boolean => plugin.manifest.id === id || plugin.artifactId === id;

// The spec types `configuration` as an open record; the installer stores a PluginConfig in it.
type PluginReferenceLike = {
  id: string;
  configuration?: Partial<PluginConfig>;
  serviceConfiguration?: Record<string, Partial<PluginConfig>>;
};

/** Project config from the spec reference, a service's override layered on top; manifest defaults fill the rest. */
export function configFor(plugin: LoadedPlugin, specData: ProjectSpecification, serviceId?: string): PluginConfig {
  const reference = (specData.plugins as PluginReferenceLike[] | undefined)?.find(
    (entry) => isPinnedAs(plugin, entry.id),
  );
  const project = mergeConfig(plugin.manifest, plugin.config ?? reference?.configuration ?? null);
  const override = serviceId === undefined ? undefined : reference?.serviceConfiguration?.[serviceId];
  if (!override) return project;
  return mergeConfig(plugin.manifest, {
    options: { ...project.options, ...(override.options ?? {}) },
    rules: { ...project.rules, ...(override.rules ?? {}) },
  });
}

export type ApplyStackInput = {
  plugins: LoadedPlugin[];
  spec: ProjectSpecificationAPI;
  /** Raw spec object; handed to plugins as ctx.specData and hashed into the sync manifest. */
  specData: ProjectSpecification;
  /** Spec order; target:'service' plugins run once per entry. */
  services: { id: string }[];
  /** PluginInstallation.serviceIds per plugin id; absent or empty means every service. Kept out of
   * LoadedPlugin because a loaded catalog is memoised across projects and a scope is project state. */
  serviceScope?: Record<string, string[]>;
  validate?: ValidateContext;
  root?: string;
};

export type PluginRunReport = PluginWriteReport & { log: string[] };

export type ApplyStackResult = {
  ordered: string[];
  rendered: { path: string; content: string; pluginId: string }[];
  reports: Record<string, PluginRunReport>;
  errors: string[];
};

export class AppliedPluginsView implements AppliedPlugins {
  private readonly byId = new Map<string, AppliedPluginInfo>();

  constructor(plugins: { manifest: PluginManifestV2; artifactId?: string }[]) {
    for (const { manifest, artifactId } of plugins) {
      this.byId.set(manifest.id, {
        id: manifest.id,
        ...(artifactId === undefined ? {} : { artifactId }),
        version: manifest.version,
        manifest,
      });
    }
  }

  attachReport(id: string, report: PluginWriteReport): void {
    const info = this.byId.get(id);
    if (info) info.report = report;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  get(id: string): AppliedPluginInfo | undefined {
    return this.byId.get(id);
  }

  all(): AppliedPluginInfo[] {
    return [...this.byId.values()];
  }
}

/**
 * Fresh generation into a scratch store, strictly root→leaf. Aborts on the first failing plugin —
 * everything after it would build on a tree nobody intended.
 */
export async function applyStack(input: ApplyStackInput): Promise<ApplyStackResult> {
  const manifests = input.plugins.map((plugin) => plugin.manifest);
  const errors = validateStack(manifests, input.validate);
  const { ordered, errors: orderErrors } = orderPlugins(manifests);
  errors.push(...orderErrors);
  if (errors.length > 0) return { ordered: [], rendered: [], reports: {}, errors };

  const scratch = new MemoryStore();
  const applied = new AppliedPluginsView(input.plugins);
  const reports: Record<string, PluginRunReport> = {};
  const writerOf = new Map<string, string>();
  const byId = new Map(input.plugins.map((plugin) => [plugin.manifest.id, plugin]));

  for (const id of ordered) {
    const plugin = byId.get(id)!;
    const workspace = new RecordingWorkspace(scratch, input.root ?? '');
    const log: string[] = [];
    const serviceConfig = Object.fromEntries(
      input.services.map((service) => [service.id, configFor(plugin, input.specData, service.id)]),
    );
    const scope = input.serviceScope?.[id];
    const targeted = scope?.length
      ? input.services.filter((service) => scope.includes(service.id))
      : input.services;
    const runs =
      plugin.manifest.target === 'service'
        ? targeted.map((service) => ({ serviceId: service.id as string | undefined, config: serviceConfig[service.id]! }))
        : [{ serviceId: undefined, config: configFor(plugin, input.specData) }];

    for (const run of runs) {
      // Published versions before 0.3.0 gate on ctx.specDiff; null is what they read as "render everything".
      const ctx: PluginContext & { specDiff: null } = {
        specDiff: null,
        spec: input.spec,
        specData: input.specData,
        ...(run.serviceId === undefined ? {} : { serviceId: run.serviceId }),
        config: run.config,
        serviceConfig,
        workspace,
        plugins: applied,
        log: (level, message) => log.push(`${level}: ${message}`),
      };
      try {
        await plugin.module.apply(ctx);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${id}: apply failed — ${message}`);
        // What the failing plugin logged is what its author needs most.
        reports[id] = { ...workspace.report(), log };
        return { ordered, rendered: [], reports, errors };
      }
    }

    const report = workspace.report();
    const touched = [...report.created, ...report.modified, ...report.deleted];
    const stray = strayPath(plugin.manifest.ownedPaths, touched);
    if (stray) {
      errors.push(`${id}: touched ${stray} outside its ownedPaths`);
      return { ordered, rendered: [], reports, errors };
    }
    const appended = touched.find((path) => (plugin.manifest.appendPaths ?? []).some((pattern) => matchesOwnedPath(pattern, path)));
    if (appended) {
      errors.push(`${id}: render touched ${appended}, which only transition may create`);
      return { ordered, rendered: [], reports, errors };
    }
    reports[id] = { ...report, log };
    applied.attachReport(id, report);
    for (const path of [...report.created, ...report.modified]) writerOf.set(path, id);
    for (const path of report.deleted) writerOf.delete(path);
  }

  const rendered = scratch
    .list()
    .map((path) => ({ path, content: scratch.read(path)!, pluginId: writerOf.get(path) ?? 'unknown' }));
  return { ordered, rendered, reports, errors };
}

export type GenerateResult = ApplyStackResult;

/**
 * A fresh render written into `store`, plus the spec it came from. Hand edits survive through the
 * ChangeSet between two renders, never through a plugin looking at what is already there.
 */
export async function generateStack(
  store: FileStore,
  input: ApplyStackInput,
): Promise<GenerateResult> {
  const applied = await applyStack(input);
  if (applied.errors.length > 0) return applied;

  for (const file of applied.rendered) store.write(file.path, file.content);
  writeSpecSnapshot(store, input.specData);

  return applied;
}
