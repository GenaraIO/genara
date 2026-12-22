import { mkdirSync } from 'node:fs';
import type { FileStore } from '@genara-io/engine';
import type { ProjectSpecification } from '@genara-io/model';
import { getDb } from '../db';
import { linkFolderToLocalProject } from '../config';
import { loadPreviousPlugins, syncRenderSpec, type SyncResult } from '../sync/render';
import { DiskStore } from '@genara-io/engine/sync';
import { loadPluginSet, readLocalPlugins, scanLocalPath, type LocalSource } from '../plugins/sources';
import { buildProjectSpecification } from './export';
import { findUnreachedDatabases } from './model-warnings';

export type RenderToFolderOptions = {
  pluginsDir?: string;
  services?: string[];
  nodeModules?: string;
  /** Computes the difference against the folder but writes nothing. */
  dryRun?: boolean;
};

export type RenderToFolderResult = SyncResult & { projectId: string; folder: string; unchanged: boolean; dryRun: boolean; pluginSources: Record<string, string> };

// Reads from the folder, keeps every write in memory: a render plan changes nothing on disk.
class OverlayStore implements FileStore {
  private readonly written = new Map<string, string | null>();

  constructor(private readonly disk: DiskStore) {}

  read(relative: string): string | null {
    return this.written.has(relative) ? (this.written.get(relative) ?? null) : this.disk.read(relative);
  }

  write(relative: string, content: string): void {
    this.written.set(relative, content);
  }

  remove(relative: string): void {
    this.written.set(relative, null);
  }

  list(): string[] {
    return [...new Set([...this.disk.list(), ...this.written.keys()])].filter((file) => this.written.get(file) !== null).sort();
  }
}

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

/** Builds the spec from the tables, loads the plugins it pins and applies the difference to the project folder. */
export async function renderProjectToFolder(projectId: string, options: RenderToFolderOptions = {}): Promise<RenderToFolderResult> {
  const dryRun = options.dryRun === true;
  const project = await getDb().project.findFirst({ where: { id: projectId, deleted_at: null } });
  if (!project) return emptyResult(projectId, '', dryRun, ['ERR_PROJECT_NOT_FOUND']);
  return runExclusive(projectId, async () => {
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId))) as ProjectSpecification;
    const wanted = (spec.plugins ?? []).filter((entry) => entry.enabled).map((entry) => ({ id: entry.id, version: entry.version }));
    if (wanted.length === 0) return emptyResult(projectId, project.folder_path, dryRun, ['ERR_NO_PLUGIN_ENABLED']);
    const local = await readLocalPlugins();
    const sources: LocalSource[] = [...local.sources, ...(options.pluginsDir ? scanLocalPath(options.pluginsDir) : [])];
    const folders = [...local.folders, ...(options.pluginsDir ? [options.pluginsDir] : [])];
    const set = await loadPluginSet(wanted, { sources, folders, nodeModules: options.nodeModules });
    if (set.errors.length > 0) return emptyResult(projectId, project.folder_path, dryRun, set.errors);
    mkdirSync(project.folder_path, { recursive: true });
    // The rendered folder is the project's folder: the CLI finds the project there as it finds it after genara init.
    if (!dryRun) linkFolderToLocalProject(project.folder_path, projectId);
    const disk = new DiskStore(project.folder_path);
    const store = dryRun ? new OverlayStore(disk) : disk;
    const previous = await loadPreviousPlugins(store, set.plugins, (missing) => loadPluginSet(missing, { sources, folders, nodeModules: options.nodeModules }));
    if (previous.errors.length > 0) return emptyResult(projectId, project.folder_path, dryRun, previous.errors);
    const result = await syncRenderSpec(store, spec, set.plugins, options.services, previous.plugins, project.folder_path);
    const changed = result.written.length + result.deleted.length + result.merged.length + result.conflicts.length;
    // A local project: `databases link` answers 501 here, so the warning names only the workflow arrow.
    const warnings = result.warnings && findUnreachedDatabases(spec, { local: true });
    return { ...result, warnings, projectId, folder: project.folder_path, unchanged: result.ok && changed === 0, dryRun, pluginSources: set.from };
  });
}
