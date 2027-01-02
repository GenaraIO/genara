import type {
  PluginElementType,
  ProjectSpecification,
  ProjectSpecificationAPI,
} from '@genara-io/model';
import type { AppliedPluginInfo, AppliedPlugins, PluginConfig, PluginContext, PluginWriteReport } from '@genara-io/plugin-sdk';
import type { PluginModule } from '@genara-io/plugin-sdk';
import { findElementConfig, listElements, mergeElementConfig, referenceOf } from '@genara-io/plugin-sdk';
import type { PluginManifestV2 } from '@genara-io/plugin-sdk';
import { orderPlugins, validateStack, type ValidateContext } from './order.js';
import { MemoryStore } from './memory-store.js';
import { RecordingWorkspace } from './workspace.js';
import { matchesOwnedPath, strayPath } from './owned-paths.js';
import type { FileStore } from './file-store.js';
import { writeSpecSnapshot } from './spec-snapshot.js';
import { mergeInput } from './merge-workloads.js';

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

/** The host view the settings of one plugin are read through. */
const viewOf = (plugin: LoadedPlugin, specData: ProjectSpecification) => ({ specData, plugins: new AppliedPluginsView([plugin]) });

/** Project config from the spec reference, an element's own on top; manifest defaults fill the rest. */
export function configFor(plugin: LoadedPlugin, specData: ProjectSpecification, element?: { type: PluginElementType; id: string }): PluginConfig {
  const view = viewOf(plugin, specData);
  const reference = referenceOf(view, plugin.manifest.id);
  const stored = plugin.config ?? (reference?.configuration as Partial<PluginConfig> | undefined);
  return mergeElementConfig(plugin.manifest, stored, element && findElementConfig(reference, element.type, element.id));
}

export type PluginRun = { serviceId?: string; config: PluginConfig };

/** How often a plugin runs: once per service it applies to, or once for the project. */
export function listRuns(plugin: LoadedPlugin, specData: ProjectSpecification, services: { id: string }[]): PluginRun[] {
  if (plugin.manifest.target !== 'service') return [{ config: configFor(plugin, specData) }];
  const chosen = listElements(viewOf(plugin, specData), plugin.manifest.id, 'service');
  return services.filter(({ id }) => chosen.includes(id)).map(({ id }) => ({ serviceId: id, config: configFor(plugin, specData, { type: 'service', id }) }));
}

export type ApplyStackInput = {
  plugins: LoadedPlugin[];
  spec: ProjectSpecificationAPI;
  /** Raw spec object; handed to plugins as ctx.specData and hashed into the sync manifest. */
  specData: ProjectSpecification;
  /** Spec order; a target:'service' plugin runs once per entry it applies to. */
  services: { id: string }[];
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
export async function applyStack(request: ApplyStackInput): Promise<ApplyStackResult> {
  const manifests = request.plugins.map((plugin) => plugin.manifest);
  const errors = validateStack(manifests, request.validate);
  const { ordered, errors: orderErrors } = orderPlugins(manifests);
  errors.push(...orderErrors);
  if (errors.length > 0) return { ordered: [], rendered: [], reports: {}, errors };
  let merged: ReturnType<typeof mergeInput>;
  try {
    merged = mergeInput(request);
  } catch (error) {
    return { ordered, rendered: [], reports: {}, errors: [error instanceof Error ? error.message : String(error)] };
  }
  const { input, extras } = merged;

  const scratch = new MemoryStore();
  const applied = new AppliedPluginsView(input.plugins);
  const reports: Record<string, PluginRunReport> = {};
  const writerOf = new Map<string, string>();
  const byId = new Map(input.plugins.map((plugin) => [plugin.manifest.id, plugin]));

  for (const id of ordered) {
    const plugin = byId.get(id)!;
    const workspace = new RecordingWorkspace(scratch, input.root ?? '');
    const log: string[] = [];
    for (const run of listRuns(plugin, input.specData, input.services)) {
      const ctx: PluginContext = {
        spec: input.spec,
        specData: input.specData,
        ...extras,
        ...(run.serviceId === undefined ? {} : { serviceId: run.serviceId }),
        config: run.config,
        configFor: (type, elementId) => configFor(plugin, input.specData, { type, id: elementId }),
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
