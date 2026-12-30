import { mkdirSync } from 'node:fs';
import type { ProjectSpecification } from '@genara-io/model';
import { getDb } from '../db';
import { readProjectFolder } from '../project-folder-db';
import { linkFolderToLocalProject } from '../config';
import { loadPreviousPlugins, renderSnapshot, syncRenderSpec, type SyncResult } from '../sync/render';
import { DiskStore, OverlayStore, type FileDiff } from '@genara-io/sync';
import { loadPluginSet, readLocalPlugins, scanLocalPath, type LocalSource } from '../plugins/sources';
import { buildProjectSpecification } from './export';
import { findModelWarnings } from './model-warnings';

export type RenderToFolderOptions = {
  pluginsDir?: string;
  services?: string[];
  nodeModules?: string;
  /** Computes the difference against the folder but writes nothing. */
  dryRun?: boolean;
};

export type RenderToFolderResult = SyncResult & { projectId: string; folder: string; unchanged: boolean; dryRun: boolean; pluginSources: Record<string, string>; diffs?: FileDiff[] };

// One render per project at a time: two writers on one folder would merge against a half-written tree.
const running = new Map<string, Promise<unknown>>();

async function runExclusive<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const before = running.get(projectId) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(task);
  running.set(projectId, next);
  try {
    return await next;
  } finally {
    if (running.get(projectId) === next) running.delete(projectId);
  }
}

const emptyResult = (projectId: string, folder: string, dryRun: boolean, errors: string[], logs: Record<string, string[]> = {}): RenderToFolderResult => ({
  ok: false, written: [], deleted: [], merged: [], conflicts: [], logs, errors, serviceIds: [], projectId, folder, unchanged: false, dryRun, pluginSources: {},
});

/** What the last render into the project folder wrote, made again; the model as it is now does not matter, and nothing is written. */
export async function renderLastSnapshot(projectId: string, options: Pick<RenderToFolderOptions, 'pluginsDir' | 'services' | 'nodeModules'> = {}): Promise<{ rendered?: Record<string, string>; errors: string[] }> {
  const store = new DiskStore(await readProjectFolder(projectId));
  const local = await readLocalPlugins();
  const sources: LocalSource[] = [...local.sources, ...(options.pluginsDir ? scanLocalPath(options.pluginsDir) : [])];
  const folders = [...local.folders, ...(options.pluginsDir ? [options.pluginsDir] : [])];
  const pinned = await loadPreviousPlugins(store, [], (wanted) => loadPluginSet(wanted, { sources, folders, nodeModules: options.nodeModules }));
  return pinned.errors.length > 0 ? { errors: pinned.errors } : renderSnapshot(store, pinned.plugins, options.services);
}

/** Builds the spec from the tables, loads the plugins it pins and applies the difference to the project folder. */
export async function renderProjectToFolder(projectId: string, options: RenderToFolderOptions = {}): Promise<RenderToFolderResult> {
  const dryRun = options.dryRun === true;
  const project = await getDb().project.findFirst({ where: { id: projectId, deleted_at: null } });
  if (!project) return emptyResult(projectId, '', dryRun, ['ERR_PROJECT_NOT_FOUND']);
  const folder = await readProjectFolder(projectId);
  return runExclusive(projectId, async () => {
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId))) as ProjectSpecification;
    const wanted = (spec.plugins ?? []).map((entry) => ({ id: entry.id, version: entry.version }));
    if (wanted.length === 0) return emptyResult(projectId, folder, dryRun, ['ERR_NO_PLUGIN_ENABLED']);
    const local = await readLocalPlugins();
    const sources: LocalSource[] = [...local.sources, ...(options.pluginsDir ? scanLocalPath(options.pluginsDir) : [])];
    const folders = [...local.folders, ...(options.pluginsDir ? [options.pluginsDir] : [])];
    const set = await loadPluginSet(wanted, { sources, folders, nodeModules: options.nodeModules });
    if (set.errors.length > 0) return emptyResult(projectId, folder, dryRun, set.errors);
    mkdirSync(folder, { recursive: true });
    // The rendered folder is the project's folder: the CLI finds the project there as it finds it after genara init.
    if (!dryRun) linkFolderToLocalProject(folder, projectId);
    const disk = new DiskStore(folder);
    const overlay = dryRun ? new OverlayStore(disk) : undefined;
    const store = overlay ?? disk;
    const previous = await loadPreviousPlugins(store, set.plugins, (missing) => loadPluginSet(missing, { sources, folders, nodeModules: options.nodeModules }));
    if (previous.errors.length > 0) return emptyResult(projectId, folder, dryRun, previous.errors);
    const result = await syncRenderSpec(store, spec, set.plugins, options.services, previous.plugins, folder);
    const changed = result.written.length + result.deleted.length + result.merged.length + result.conflicts.length;
    const warnings = result.warnings && findModelWarnings(spec);
    return { ...result, warnings, projectId, folder, unchanged: result.ok && changed === 0, dryRun, pluginSources: set.from, ...(overlay ? { diffs: overlay.listDiffs() } : {}) };
  });
}
