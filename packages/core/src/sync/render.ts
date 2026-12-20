import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { diffRenders, MemoryStore, renderProject, SPEC_SNAPSHOT_PATH, type FileStore, type FileTree, type LoadedPlugin } from '@genara-io/engine';
import { linkNodeModules, loadPluginFromBundle, loadPluginsFrom } from '@genara-io/engine/runtime';
import type { ProjectSpecification } from '@genara-io/model';
import { collectPluginWarnings, type PluginWarning } from '../plugins/plugin-warnings';
import { findNodeModules, loadPluginSet, scanLocalPath, type WantedPlugin } from '../plugins/sources';
import { DiskStore } from './disk-store';
import { formatChangeSet, formatHints, writeRenderCopies } from './format-sync';
import { readFormatSetup } from './formatter';
import { localPin, readArchive } from '../plugins/archive';
import { readSpecSnapshot } from './spec-snapshot';
import { applyDiff, CONFLICT_HINT, rejects } from './sync';
import { isTrusted } from '../plugins/trust';

export type RenderOptions = { spec: string; plugins?: string; archives?: string[]; out: string; services?: string[]; nodeModules?: string };

export type SyncOptions = Omit<RenderOptions, 'out'> & { into: string };

export type RenderResult = { ok: boolean; files: number; serviceIds: string[]; logs: Record<string, string[]>; errors: string[]; messages: string[] };

export type SyncResult = {
  ok: boolean;
  written: string[];
  deleted: string[];
  merged: string[];
  conflicts: string[];
  logs: Record<string, string[]>;
  errors: string[];
  serviceIds: string[];
  /** Formatters the project declares but has not installed: their files stay unformatted. */
  hints?: string[];
};

/** Plugins from the directory, with archives replacing the plugin of the same id; errors say what was refused. */
export async function loadPlugins(options: Pick<RenderOptions, 'plugins' | 'archives' | 'nodeModules'>): Promise<{ plugins: LoadedPlugin[]; errors: string[]; messages: string[] }> {
  const archives = options.archives ?? [];
  if (!options.plugins && archives.length === 0) return { plugins: [], errors: ['render needs a plugins directory, an archive, or both'], messages: [] };
  const nodeModules = options.nodeModules ?? findNodeModules();
  const overlays: LoadedPlugin[] = [];
  const messages: string[] = [];
  for (const file of archives) {
    const archive = readArchive(readFileSync(file, 'utf8'));
    if (!isTrusted(archive.manifest.id, archive.sha256)) return { plugins: [], errors: [`${archive.manifest.id} is not trusted; run \`plugin trust\` for ${file} first`], messages };
    messages.push(`${archive.manifest.id}@${archive.manifest.version} from disk, ${localPin(archive)}`);
    overlays.push(await loadPluginFromBundle(archive.manifest, archive.bundle, { nodeModules }));
  }
  let directory: LoadedPlugin[] = [];
  if (options.plugins) {
    if (!existsSync(path.join(options.plugins, 'node_modules'))) linkNodeModules(options.plugins, nodeModules);
    directory = await loadPluginsFrom(options.plugins);
  }
  // A plugin from an archive replaces the directory's plugin of the same id, one by one (like a dev override).
  const overlaid = new Set(overlays.map((plugin) => plugin.manifest.id));
  return { plugins: [...directory.filter((plugin) => !overlaid.has(plugin.manifest.id)), ...overlays], errors: [], messages };
}

const collectLogs = (reports: Record<string, { log: string[] }>): Record<string, string[]> => Object.fromEntries(Object.entries(reports).map(([id, report]) => [id, report.log]));

/** Renders a spec with the plugins on disk into an empty directory; offline, nothing leaves the machine. */
export async function renderCommand(options: RenderOptions): Promise<RenderResult> {
  const empty: RenderResult = { ok: false, files: 0, serviceIds: [], logs: {}, errors: [], messages: [] };
  if (existsSync(options.out) && readdirSync(options.out).length > 0) return { ...empty, errors: [`${options.out} is not empty; render writes into an empty directory`] };
  const specData = JSON.parse(readFileSync(options.spec, 'utf8')) as ProjectSpecification;
  const loaded = await loadPlugins(options);
  if (loaded.errors.length > 0) return { ...empty, errors: loaded.errors, messages: loaded.messages };
  const result = await renderProject(new DiskStore(options.out), { specData, plugins: loaded.plugins, serviceIds: options.services });
  return { ok: result.errors.length === 0, files: result.rendered.length, serviceIds: result.serviceIds, logs: collectLogs(result.reports), errors: result.errors, messages: loaded.messages };
}

type TreeRender = { tree: FileTree | null; errors: string[]; logs: Record<string, string[]> };

// One render into memory, as a file tree.
async function renderTree(specData: ProjectSpecification, plugins: LoadedPlugin[], serviceIds: string[] | undefined): Promise<TreeRender & { serviceIds: string[] }> {
  const store = new MemoryStore();
  const result = await renderProject(store, { specData, plugins, serviceIds });
  const logs = collectLogs(result.reports);
  if (result.errors.length > 0) return { tree: null, errors: result.errors, logs, serviceIds: result.serviceIds };
  return { tree: new Map(Object.entries(store.snapshot())), errors: [], logs, serviceIds: result.serviceIds };
}

export const PREVIOUS_PLUGINS_HINT = 'Without the old version, render into an empty folder (`genara render --spec <file> --out <empty dir>`) and carry the changes over by hand.';

export type PluginLoader = (wanted: WantedPlugin[]) => Promise<{ plugins: LoadedPlugin[]; errors: string[] }>;

const readSnapshotSpec = (store: FileStore): ProjectSpecification | undefined => readSpecSnapshot(store) as ProjectSpecification | undefined;

/** The plugins the folder's last render pinned: the current ones where the version matches, the rest from `load`. */
export async function loadPreviousPlugins(store: FileStore, current: LoadedPlugin[], load: PluginLoader): Promise<{ plugins: LoadedPlugin[]; errors: string[] }> {
  const wanted = (readSnapshotSpec(store)?.plugins ?? []).filter((entry) => entry.enabled).map((entry) => ({ id: entry.id, version: entry.version }));
  const reused = current.filter((plugin) => wanted.some((entry) => entry.id === plugin.manifest.id && entry.version === plugin.manifest.version));
  const missing = wanted.filter((entry) => !reused.some((plugin) => plugin.manifest.id === entry.id));
  if (missing.length === 0) return { plugins: reused, errors: [] };
  const loaded = await load(missing);
  return { plugins: [...reused, ...loaded.plugins], errors: loaded.errors.map((error) => `previous render: ${error}. ${PREVIOUS_PLUGINS_HINT}`) };
}

/**
 * Renders the old spec (the snapshot in the folder) with the plugins it pinned and the new one, and applies only the difference:
 * hand edits outside the changed lines stay, a clash lands in a `.rej` file.
 */
export async function syncRenderSpec(store: FileStore, specData: ProjectSpecification, plugins: LoadedPlugin[], serviceIds?: string[], previousPlugins: LoadedPlugin[] = plugins, root?: string): Promise<SyncResult> {
  const failed = (errors: string[], logs: Record<string, string[]> = {}): SyncResult => ({ ok: false, written: [], deleted: [], merged: [], conflicts: [], logs, errors, serviceIds: [] });
  const previous = readSnapshotSpec(store);
  const before = previous ? await renderTree(previous, previousPlugins, serviceIds) : { tree: new Map<string, string>(), errors: [], logs: {}, serviceIds: [] };
  const after = await renderTree(specData, plugins, serviceIds);
  if (!before.tree) return failed(before.errors.map((error) => `previous render: ${error}`), before.logs);
  if (!after.tree) return failed(after.errors, after.logs);

  const diff = diffRenders(before.tree, after.tree);
  // Without a folder on disk there is no formatter to ask; the server's edits apply as they are.
  const formatted = await formatChangeSet(root ?? '', store, { ops: diff.ops.filter((op) => (op.op === 'rename' ? op.from !== SPEC_SNAPSHOT_PATH && op.to !== SPEC_SNAPSHOT_PATH : op.path !== SPEC_SNAPSHOT_PATH)) }, root === undefined ? () => ({}) : undefined, root === undefined ? undefined : readFormatSetup(root), before.tree);
  const changeSet = formatted.changeSet;
  const applied = applyDiff(store, changeSet);
  writeRenderCopies(store, formatted.copies);
  for (const [file, text] of rejects(changeSet, applied.conflicts)) store.write(`${file}.rej`, text);
  // The kernel always renders the snapshot, so the next sync diffs against exactly these bytes.
  store.write(SPEC_SNAPSHOT_PATH, after.tree.get(SPEC_SNAPSHOT_PATH)!);
  const conflicts = applied.conflicts.map((conflict) => conflict.path);
  return { ok: conflicts.length === 0, written: applied.changed, deleted: applied.deleted, merged: applied.drifted, conflicts, logs: after.logs, errors: [], serviceIds: after.serviceIds, hints: formatHints(formatted) };
}

/** The result with what the plugins warned about as its first field, so the caller reads them before files and logs. */
export const putWarningsFirst = <T extends { logs: Record<string, string[]> }>(result: T): { warnings: PluginWarning[] } & T => ({ warnings: collectPluginWarnings(result.logs), ...result });

export const formatWarnings = (warnings: PluginWarning[]): string[] => warnings.map((warning) => `warning ${warning.plugin}: ${warning.message}`);

/** Like `genara render --into`: a spec file and the plugins on disk, applied as a difference to the folder. */
export async function syncRenderCommand(options: SyncOptions): Promise<SyncResult> {
  const specData = JSON.parse(readFileSync(options.spec, 'utf8')) as ProjectSpecification;
  const loaded = await loadPlugins(options);
  const failed = (errors: string[]): SyncResult => ({ ok: false, written: [], deleted: [], merged: [], conflicts: [], logs: {}, errors, serviceIds: [] });
  if (loaded.errors.length > 0) return failed(loaded.errors);
  const store = new DiskStore(options.into);
  const sources = options.plugins ? scanLocalPath(options.plugins, 'directory') : [];
  const archives = (options.archives ?? []).flatMap((file) => scanLocalPath(file, 'archive'));
  const previous = await loadPreviousPlugins(store, loaded.plugins, (wanted) => loadPluginSet(wanted, { sources, archives, nodeModules: options.nodeModules }));
  if (previous.errors.length > 0) return failed(previous.errors);
  return syncRenderSpec(store, specData, loaded.plugins, options.services, previous.plugins, options.into);
}

/** The lines `genara render --into` prints for a result. */
export function formatSyncResult(result: SyncResult): string[] {
  const lines = Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`));
  for (const error of result.errors) lines.push(`error: ${error}`);
  for (const file of result.written.filter((written) => !result.merged.includes(written))) lines.push(`  written   ${file}`);
  for (const file of result.deleted) lines.push(`  deleted   ${file}`);
  for (const file of result.merged) lines.push(`  merged    ${file} (your edits kept)`);
  for (const file of result.conflicts) lines.push(`  conflict  ${file} (see ${file}.rej)`);
  const changed = result.written.length + result.deleted.length;
  if (result.errors.length === 0) lines.push(`${changed || 'nothing'} changed${result.conflicts.length ? `, ${result.conflicts.length} conflict(s)` : ''}`);
  if (result.errors.length === 0 && result.conflicts.length > 0) lines.push(CONFLICT_HINT);
  lines.push(...(result.hints ?? []));
  return lines;
}
