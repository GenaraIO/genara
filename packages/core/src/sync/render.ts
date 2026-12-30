import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { diffRenders, isPinnedAs, matchesOwnedPath, MemoryStore, renderProject, SPEC_SNAPSHOT_PATH, transitionProject, type FileStore, type FileTree, type LoadedPlugin, type RenderProjectInput, type RenderProjectResult } from '@genara-io/engine';
import { linkNodeModules, loadPluginsFrom } from '@genara-io/engine/runtime';
import { migrateSpec, type ProjectSpecification } from '@genara-io/model';
import { collectPluginWarnings, type PluginWarning } from '../plugins/plugin-warnings';
import { matchPin, pinLocalPlugins } from '../plugins/pins';
import { findNodeModules, loadDirectorySource, loadPluginSet, readLocalPlugins, scanLocalPath, type LocalPlugins, type LocalSource, type WantedPlugin } from '../plugins/sources';
import { CONFLICT_HINT, DiskStore, readSpecSnapshot, syncFolder, type FileChange, type OpenMethods } from '@genara-io/sync';
import { formatHints, readFormatSetup } from './formatter';
import { findSpecIssues, formatSpecIssues } from '../spec/check';
import { findModelWarnings } from '../spec/model-warnings';

export type RenderOptions = {
  spec: string;
  plugins?: string;
  out: string;
  services?: string[];
  nodeModules?: string;
  /** The plugins registered locally, for a render without `plugins`; the local database when left out. */
  localPlugins?: () => Promise<LocalPlugins>;
};

export type SyncOptions = Omit<RenderOptions, 'out'> & { into: string };

export type RenderResult = { ok: boolean; files: number; serviceIds: string[]; logs: Record<string, string[]>; errors: string[]; messages: string[]; warnings?: PluginWarning[] };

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
  /** The methods whose logic is still to be written, or to be looked at again, per file. */
  methods?: OpenMethods[];
  /** What changed in the written files that were there before. */
  changes?: FileChange[];
  /** What the render did, counted; only a render into a folder has it. */
  summary?: RenderSummary;
  /** What the model itself warns about, such as a database no service reaches; putWarningsFirst adds the plugins' warnings. */
  warnings?: PluginWarning[];
};

/** Files counted: `updated` holds the `merged` ones (hand edits kept), `unchanged` are rendered files the render left as they were. */
export type RenderSummary = {
  created: number;
  updated: number;
  deleted: number;
  merged: number;
  conflicts: number;
  unchanged: number;
  /** Per plugin: the files it renders, and how many of them this render changed, deleted or left in conflict. */
  plugins: Record<string, { files: number; changed: number }>;
};

const collectPins = (spec: ProjectSpecification | undefined): WantedPlugin[] => (spec?.plugins ?? []).map((entry) => ({ id: entry.id, version: entry.version }));

const pinsOf = (spec: ProjectSpecification | undefined): string[] => collectPins(spec).map((entry) => entry.id);

const formatPinned = (matched: string[]): string[] => (matched.length ? [`the platform's pins took the plugins of the same name: ${matched.join(', ')}`] : []);

/**
 * The plugins of a `--plugins` directory. Bun imports their TypeScript as it is; node resolves no import
 * without its extension, so there the plugins the pins name are built to bundles first, as a local project renders
 * them. A pin of the platform (`<namespace id>/nestjs`) takes the plugin of the same name (genara/nestjs).
 */
export async function loadPlugins(options: { plugins: string; nodeModules?: string }, pins: string[] = []): Promise<{ plugins: LoadedPlugin[]; errors: string[]; messages: string[] }> {
  const nodeModules = options.nodeModules ?? findNodeModules();
  let plugins: LoadedPlugin[];
  if (process.versions.bun) {
    if (!existsSync(path.join(options.plugins, 'node_modules'))) linkNodeModules(options.plugins, nodeModules);
    plugins = await loadPluginsFrom(options.plugins);
  } else {
    const sources = scanLocalPath(options.plugins);
    const wanted = new Set(pins.map((pin) => matchPin(pin, sources.map((source) => source.manifest.id))));
    plugins = await Promise.all(sources.filter((source) => wanted.has(source.manifest.id)).map((source) => loadDirectorySource(source, nodeModules)));
  }
  const pinned = pinLocalPlugins(pins, plugins);
  return { plugins: pinned.plugins, errors: [], messages: formatPinned(pinned.matched) };
}

// The local database, or why it could not be read: a render then still tries the registry.
async function readLocalPluginsSafely(): Promise<LocalPlugins> {
  try {
    return await readLocalPlugins();
  } catch (error) {
    return { sources: [], folders: [], unavailable: `the local database could not be opened: ${error instanceof Error ? error.message : String(error)}` };
  }
}

type ResolvedPlugins = { plugins: LoadedPlugin[]; errors: string[]; messages: string[]; local: LocalPlugins };

/**
 * The plugins a spec pins, as the render of a local project finds them: the plugins registered locally of the same version first,
 * then the registry. `--plugins` wins over both. A platform pin takes the local plugin of the same name and version.
 */
export async function resolveSpecPlugins(options: Pick<RenderOptions, 'plugins' | 'nodeModules' | 'localPlugins'>, wanted: WantedPlugin[], pins: string[] = wanted.map((entry) => entry.id)): Promise<ResolvedPlugins> {
  if (options.plugins) return { ...(await loadPlugins({ plugins: options.plugins, nodeModules: options.nodeModules }, pins)), local: { sources: scanLocalPath(options.plugins), folders: [options.plugins] } };
  const local = await (options.localPlugins ?? readLocalPluginsSafely)();
  const ids = local.sources.map((source) => source.manifest.id);
  const byLocalName = wanted.map((entry) => {
    const id = matchPin(entry.id, ids);
    return id && local.sources.some((source) => source.manifest.id === id && source.manifest.version === entry.version) ? { ...entry, id } : entry;
  });
  const set = await loadPluginSet(byLocalName, { sources: local.sources, folders: local.folders, unavailable: local.unavailable, nodeModules: options.nodeModules });
  const pinned = pinLocalPlugins(pins, set.plugins);
  return { plugins: pinned.plugins, errors: set.errors, messages: formatPinned(pinned.matched), local };
}

/** A specification file, parsed and checked; a broken one comes back as one error per failing field, path first. */
export function readSpecFile(file: string): { spec: ProjectSpecification } | { errors: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { errors: [`${file} is no readable JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  // A file of an older major reads as its migration.
  value = migrateSpec(value).spec;
  const issues = findSpecIssues(value);
  if (issues.length === 0) return { spec: value as ProjectSpecification };
  return { errors: formatSpecIssues(issues).map((line) => `${file}: ${line}`) };
}

const collectLogs = (reports: Record<string, { log: string[] }>): Record<string, string[]> => Object.fromEntries(Object.entries(reports).map(([id, report]) => [id, report.log]));

const mergeLogs = (first: Record<string, string[]>, second: Record<string, string[]>): Record<string, string[]> =>
  Object.fromEntries([...new Set([...Object.keys(first), ...Object.keys(second)])].map((id) => [id, [...(first[id] ?? []), ...(second[id] ?? [])]]));

// A folder without one appended file starts now: rendered before it had migrations, it gets the first one, not a step.
function hasAppended(store: FileStore, plugins: LoadedPlugin[]): boolean {
  const patterns = plugins.flatMap((plugin) => plugin.manifest.appendPaths ?? []);
  return patterns.length > 0 && store.list().some((file) => patterns.some((pattern) => matchesOwnedPath(pattern, file)));
}

/** The spec as its plugins read it: a platform pin (`<namespace id>/nestjs`) under the id the plugin knows itself by, as the platform renders it. */
const renamePins = (spec: ProjectSpecification, plugins: LoadedPlugin[]): ProjectSpecification => ({
  ...spec,
  plugins: spec.plugins?.map((entry) => ({ ...entry, id: plugins.find((plugin) => isPinnedAs(plugin, entry.id))?.manifest.id ?? entry.id })),
});

/** One render of a spec with platform pins; the snapshot it writes keeps those pins. */
async function renderPinned(store: FileStore, request: RenderProjectInput): Promise<RenderProjectResult> {
  const result = await renderProject(store, { ...request, specData: renamePins(request.specData, request.plugins) });
  const snapshot = result.errors.length === 0 ? store.read(SPEC_SNAPSHOT_PATH) : null;
  if (snapshot !== null) store.write(SPEC_SNAPSHOT_PATH, JSON.stringify({ ...(JSON.parse(snapshot) as ProjectSpecification), plugins: request.specData.plugins }));
  return result;
}

type Appended = { files: { path: string; content: string }[]; errors: string[]; logs: Record<string, string[]> };

/** What the plugins append for the step to this spec, such as SQL migrations, as the platform's sync does; an existing file stays. */
async function readTransition(store: FileStore, previous: ProjectSpecification | null, specData: ProjectSpecification, plugins: LoadedPlugin[], serviceIds?: string[]): Promise<Appended> {
  const before = previous && hasAppended(store, plugins) ? previous : null;
  // A step is named by updatedAt, which a model edit leaves as it is: the time of this sync keeps the steps in order.
  const stamp = new Date(Math.max(Date.now(), new Date(String(specData.updatedAt)).getTime() || 0));
  const now = renamePins(before ? { ...specData, updatedAt: stamp } : specData, plugins);
  const result = await transitionProject({ before: before && renamePins(before, plugins), specData: now, plugins, serviceIds });
  return { files: result.files.filter((file) => store.read(file.path) === null), errors: result.errors, logs: collectLogs(result.reports) };
}

/** Renders a spec into an empty directory with `--plugins`, else the local plugins, else the registry. */
export async function renderCommand(options: RenderOptions): Promise<RenderResult> {
  const empty: RenderResult = { ok: false, files: 0, serviceIds: [], logs: {}, errors: [], messages: [] };
  if (existsSync(options.out) && readdirSync(options.out).length > 0) return { ...empty, errors: [`${options.out} is not empty; render writes into an empty directory`] };
  const read = readSpecFile(options.spec);
  if ('errors' in read) return { ...empty, errors: read.errors };
  const loaded = await resolveSpecPlugins(options, collectPins(read.spec));
  if (loaded.errors.length > 0) return { ...empty, errors: loaded.errors, messages: loaded.messages };
  const store = new DiskStore(options.out);
  const result = await renderPinned(store, { specData: read.spec, plugins: loaded.plugins, serviceIds: options.services });
  // Like the platform's export: the render plus what a transition from nothing appends (the first migration).
  const appended = result.errors.length === 0 ? await readTransition(store, null, read.spec, loaded.plugins, options.services) : { files: [], errors: [], logs: {} };
  for (const file of appended.files) store.write(file.path, file.content);
  const errors = [...result.errors, ...appended.errors];
  return { ok: errors.length === 0, files: result.rendered.length + appended.files.length, serviceIds: result.serviceIds, logs: mergeLogs(collectLogs(result.reports), appended.logs), errors, messages: loaded.messages, warnings: findModelWarnings(read.spec) };
}

type TreeRender = { tree: FileTree | null; errors: string[]; logs: Record<string, string[]>; owners: Map<string, string> };

// One render into memory, as a file tree.
async function renderTree(specData: ProjectSpecification, plugins: LoadedPlugin[], serviceIds: string[] | undefined): Promise<TreeRender & { serviceIds: string[] }> {
  const store = new MemoryStore();
  const result = await renderPinned(store, { specData, plugins, serviceIds });
  const logs = collectLogs(result.reports);
  const owners = new Map(result.rendered.map((file) => [file.path, file.pluginId]));
  if (result.errors.length > 0) return { tree: null, errors: result.errors, logs, serviceIds: result.serviceIds, owners };
  return { tree: new Map(Object.entries(store.snapshot())), errors: [], logs, serviceIds: result.serviceIds, owners };
}

export const PREVIOUS_PLUGINS_HINT = 'Without the old version, render into a folder of its own (`genara plugin dev --once --spec <file> --out <dir>`) and carry the changes over by hand.';

export type PluginLoader = (wanted: WantedPlugin[]) => Promise<{ plugins: LoadedPlugin[]; errors: string[] }>;

const readSnapshotSpec = (store: FileStore): ProjectSpecification | undefined => readSpecSnapshot(store) as ProjectSpecification | undefined;

/** The plugins the folder's last render pinned: the current ones where the version matches, the rest from `load`. */
export async function loadPreviousPlugins(store: FileStore, current: LoadedPlugin[], load: PluginLoader): Promise<{ plugins: LoadedPlugin[]; errors: string[] }> {
  // A snapshot of an older major also lists the plugins that were switched off then.
  const wanted = (readSnapshotSpec(store)?.plugins ?? []).filter((entry) => (entry as { enabled?: boolean }).enabled !== false).map((entry) => ({ id: entry.id, version: entry.version }));
  const reused = current.filter((plugin) => wanted.some((entry) => isPinnedAs(plugin, entry.id) && entry.version === plugin.manifest.version));
  const missing = wanted.filter((entry) => !reused.some((plugin) => isPinnedAs(plugin, entry.id)));
  if (missing.length === 0) return { plugins: reused, errors: [] };
  const loaded = await load(missing);
  return { plugins: [...reused, ...loaded.plugins], errors: loaded.errors.map((error) => `previous render: ${error}. ${PREVIOUS_PLUGINS_HINT}`) };
}

/** The files as the last render into the folder made them, unformatted: its specification rendered again with the plugins it pinned. */
export async function renderSnapshot(store: FileStore, plugins: LoadedPlugin[], serviceIds?: string[]): Promise<{ rendered?: Record<string, string>; errors: string[] }> {
  const spec = readSnapshotSpec(store);
  if (!spec) return { errors: ['the folder has no .genara/spec.json yet'] };
  const { tree, errors } = await renderTree(spec, plugins, serviceIds);
  if (!tree) return { errors };
  return { rendered: Object.fromEntries([...tree].filter(([file]) => file !== SPEC_SNAPSHOT_PATH)), errors: [] };
}

/**
 * Renders the old spec (the snapshot in the folder) with the plugins it pinned and the new one, and applies only the difference:
 * hand edits outside the changed lines stay, a clash lands in a `.rej` file.
 */
export async function syncRenderSpec(store: FileStore, specData: ProjectSpecification, plugins: LoadedPlugin[], serviceIds?: string[], previousPlugins: LoadedPlugin[] = plugins, root?: string): Promise<SyncResult> {
  const failed = (errors: string[], logs: Record<string, string[]> = {}): SyncResult => ({ ok: false, written: [], deleted: [], merged: [], conflicts: [], logs, errors, serviceIds: [] });
  const previous = readSnapshotSpec(store);
  const before = previous ? await renderTree(previous, previousPlugins, serviceIds) : { tree: new Map<string, string>(), errors: [], logs: {}, serviceIds: [], owners: new Map<string, string>() };
  const after = await renderTree(specData, plugins, serviceIds);
  if (!before.tree) return failed(before.errors.map((error) => `previous render: ${error}`), before.logs);
  if (!after.tree) return failed(after.errors, after.logs);
  const appended = await readTransition(store, previous ?? null, specData, plugins, serviceIds);
  if (appended.errors.length > 0) return failed(appended.errors, mergeLogs(after.logs, appended.logs));

  // The same sync as `genara run`, with the change set from the two local renders in place of the server's.
  const [oldTree, newTree] = [before.tree, after.tree];
  const synced = await syncFolder({
    root: root ?? '',
    store,
    requestSync: async () => ({ spec: specData, changeSet: diffRenders(oldTree, newTree), previous: Object.fromEntries(oldTree) }),
    // Without a folder on disk there is no formatter to ask; the edits apply as they are.
    format: root === undefined ? false : readFormatSetup(root),
  });
  for (const file of appended.files) store.write(file.path, file.content);
  const added = appended.files.map((file) => file.path);
  const applied = { changed: synced.written, created: synced.created, deleted: synced.deleted, drifted: synced.merged };
  const conflicts = synced.conflicts;
  const summary = countRender(after.tree, after.owners, before.owners, { ...applied, changed: [...applied.changed, ...added], created: [...applied.created, ...added], conflicts });
  return { ok: conflicts.length === 0, written: [...applied.changed, ...added], deleted: applied.deleted, merged: applied.drifted, conflicts, logs: mergeLogs(after.logs, appended.logs), errors: [], serviceIds: after.serviceIds, hints: formatHints(synced), methods: synced.methods, changes: synced.changes, summary, warnings: findModelWarnings(specData) };
}

/** The counts of one sync: the rendered files against what the sync changed, per plugin by the plugin that wrote each file. */
export function countRender(tree: FileTree, owners: Map<string, string>, previousOwners: Map<string, string>, applied: { changed: string[]; created: string[]; deleted: string[]; drifted: string[]; conflicts: string[] }): RenderSummary {
  const touched = new Set([...applied.changed, ...applied.conflicts]);
  const files = [...tree.keys()].filter((file) => file !== SPEC_SNAPSHOT_PATH);
  const plugins: RenderSummary['plugins'] = {};
  const count = (pluginId: string | undefined, rendered: boolean, changed: boolean): void => {
    if (!pluginId) return;
    const entry = (plugins[pluginId] ??= { files: 0, changed: 0 });
    if (rendered) entry.files += 1;
    if (changed) entry.changed += 1;
  };
  for (const file of files) count(owners.get(file), true, touched.has(file));
  for (const file of applied.deleted) count(previousOwners.get(file), false, true);
  return {
    created: applied.created.length,
    updated: applied.changed.length - applied.created.length,
    deleted: applied.deleted.length,
    merged: applied.drifted.length,
    conflicts: applied.conflicts.length,
    unchanged: files.filter((file) => !touched.has(file)).length,
    plugins,
  };
}

/** The result with what the model and the plugins warned about as its first field, so the caller reads them before files and logs. */
export const putWarningsFirst = <T extends { logs: Record<string, string[]>; warnings?: PluginWarning[] }>(result: T): { warnings: PluginWarning[] } & Omit<T, 'warnings'> => {
  const { warnings = [], ...rest } = result;
  return { warnings: [...warnings, ...collectPluginWarnings(result.logs)], ...rest };
};

export const formatWarnings = (warnings: PluginWarning[]): string[] => warnings.map((warning) => `warning${warning.plugin ? ` ${warning.plugin}` : ''}: ${warning.message}`);

/** A spec file rendered into a folder: its plugins (`--plugins`, else local, else registry), applied as a difference to the folder. */
export async function syncRenderCommand(options: SyncOptions): Promise<SyncResult> {
  const failed = (errors: string[]): SyncResult => ({ ok: false, written: [], deleted: [], merged: [], conflicts: [], logs: {}, errors, serviceIds: [] });
  const read = readSpecFile(options.spec);
  if ('errors' in read) return failed(read.errors);
  const specData = read.spec;
  const store = new DiskStore(options.into);
  const loaded = await resolveSpecPlugins(options, collectPins(specData), [...new Set([...pinsOf(specData), ...pinsOf(readSnapshotSpec(store))])]);
  if (loaded.errors.length > 0) return failed(loaded.errors);
  const { sources, folders, unavailable } = loaded.local;
  const previous = await loadPreviousPlugins(store, loaded.plugins, (wanted) => loadPluginSet(wanted, { sources, folders, unavailable, nodeModules: options.nodeModules }));
  if (previous.errors.length > 0) return failed(previous.errors);
  const result = await syncRenderSpec(store, specData, loaded.plugins, options.services, previous.plugins, options.into);
  return { ...result, hints: [...loaded.messages, ...(result.hints ?? [])] };
}

/** The lines of a render into a folder (a local project's pull); a dry run (--plan) says what it would do, and that it wrote nothing. */
export function formatSyncResult(result: SyncResult & { dryRun?: boolean }): string[] {
  const would = result.dryRun === true;
  const label = (word: string): string => (would ? `would ${word}` : word).padEnd(would ? 16 : 9);
  const lines = Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`));
  for (const error of result.errors) lines.push(`error: ${error}`);
  for (const file of result.written.filter((written) => !result.merged.includes(written))) lines.push(`  ${label(would ? 'write' : 'written')} ${file}`);
  for (const file of result.deleted) lines.push(`  ${label(would ? 'delete' : 'deleted')} ${file}`);
  for (const file of result.merged) lines.push(`  ${label(would ? 'merge' : 'merged')} ${file} (your edits kept)`);
  for (const file of result.conflicts) lines.push(`  ${label('conflict')} ${file} (see ${file}.rej)`);
  const changed = result.written.length + result.deleted.length;
  const conflicts = result.conflicts.length ? `, ${result.conflicts.length} conflict(s)` : '';
  if (result.errors.length === 0 && !result.summary) lines.push(would ? `${changed || 'nothing'} would change${conflicts}; nothing written (--plan)` : `${changed || 'nothing'} changed${conflicts}`);
  if (result.errors.length === 0 && result.conflicts.length > 0) lines.push(CONFLICT_HINT);
  lines.push(...(result.hints ?? []));
  // A render into a folder ends with its counts.
  if (result.errors.length === 0 && result.summary) lines.push(...formatSummary(result.summary, would));
  return lines;
}

/** The closing lines of a render: the counts, then the files per plugin. */
export function formatSummary(summary: RenderSummary, dryRun = false): string[] {
  const counts = `${summary.created} created, ${summary.updated} updated, ${summary.deleted} deleted, ${summary.merged} merged, ${summary.conflicts} conflict(s), ${summary.unchanged} unchanged`;
  const plugins = Object.entries(summary.plugins).map(([id, entry]) => `${id} ${entry.files} file(s), ${entry.changed} changed`);
  return [dryRun ? `summary (--plan, nothing written): ${counts}` : `summary: ${counts}`, ...(plugins.length > 0 ? [`plugins: ${plugins.join('; ')}`] : [])];
}

/** The file `genara plugin dev` leaves in its output folder: a folder with it is one an earlier run wrote, and may be written fresh. */
export const DEV_MARKER = '.genara-dev';

export type DevRenderOptions = {
  spec: string;
  /** The plugin folders in development: each one plugin or a folder of plugins; they win over the version the spec pins. */
  dirs: string[];
  out: string;
  nodeModules?: string;
  /** The plugins registered locally, for the spec's other plugins; the local database when left out. */
  localPlugins?: () => Promise<LocalPlugins>;
};

export type DevRenderResult = {
  ok: boolean;
  created: string[];
  changed: string[];
  removed: string[];
  files: number;
  logs: Record<string, string[]>;
  errors: string[];
  messages: string[];
  warnings?: PluginWarning[];
};

/** Every file below a folder, by its path relative to it; the marker is not part of a render. */
function readFolderTree(root: string): Map<string, string> {
  const tree = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) tree.set(path.relative(root, full).split(path.sep).join('/'), readFileSync(full, 'utf8'));
    }
  };
  if (existsSync(root)) walk(root);
  tree.delete(DEV_MARKER);
  return tree;
}

/** Why `out` may not be written fresh, or null: it is missing, empty, or carries the marker of an earlier run. */
export function refuseDevOut(out: string): string | null {
  if (!existsSync(out)) return null;
  if (!statSync(out).isDirectory()) return `${out} is a file; --out names the folder plugin dev writes`;
  const entries = readdirSync(out);
  if (entries.length === 0 || entries.includes(DEV_MARKER)) return null;
  return `${out} holds files that genara plugin dev did not write; it writes --out fresh on each render`;
}

/**
 * The spec for a render with plugins in development: a plugin of those folders replaces the one the spec pins under its
 * name, whatever version it pins, so the spec's entry takes the folder's version. A folder's plugin the spec does not
 * name is left out (`unused`).
 */
export function pinDevPlugins(spec: ProjectSpecification, dev: LocalSource[]): { spec: ProjectSpecification; wanted: WantedPlugin[]; unused: string[] } {
  const ids = dev.map((source) => source.manifest.id);
  const used = new Set<string>();
  const plugins = (spec.plugins ?? []).map((entry) => {
    const id = matchPin(entry.id, ids);
    if (!id) return entry;
    used.add(id);
    return { ...entry, version: dev.find((source) => source.manifest.id === id)!.manifest.version };
  });
  const pinned = { ...spec, plugins };
  const wanted = collectPins(pinned).map((entry) => ({ ...entry, id: matchPin(entry.id, ids) ?? entry.id }));
  return { spec: pinned, wanted, unused: ids.filter((id) => !used.has(id)) };
}

/**
 * `genara plugin dev`: the spec rendered with the plugins in development into `out`, which afterwards holds exactly
 * this render. Files are written only where they changed, so an editor or watcher on `out` sees the difference alone.
 */
export async function renderDevCommand(options: DevRenderOptions): Promise<DevRenderResult> {
  const empty: DevRenderResult = { ok: false, created: [], changed: [], removed: [], files: 0, logs: {}, errors: [], messages: [] };
  const refused = refuseDevOut(options.out);
  if (refused) return { ...empty, errors: [refused] };
  const read = readSpecFile(options.spec);
  if ('errors' in read) return { ...empty, errors: read.errors };
  const dev = options.dirs.flatMap((dir) => scanLocalPath(dir));
  const missing = options.dirs.filter((dir) => scanLocalPath(dir).length === 0);
  if (missing.length > 0) return { ...empty, errors: missing.map((dir) => `${dir} holds no plugin: no plugin.json genara accepts in it or in a folder below it`) };
  const { spec, wanted, unused } = pinDevPlugins(read.spec, dev);
  const messages = unused.map((id) => `${id} is not in the specification, so it does not render; add it to the project (genara install) or to the spec file`);
  const devIds = new Set(dev.map((source) => source.manifest.id));
  const localPlugins = async (): Promise<LocalPlugins> => {
    const local = await (options.localPlugins ?? readLocalPluginsSafely)();
    return { ...local, sources: [...dev, ...local.sources.filter((source) => !devIds.has(source.manifest.id))], folders: [...options.dirs, ...local.folders] };
  };
  const loaded = await resolveSpecPlugins({ nodeModules: options.nodeModules, localPlugins }, wanted, pinsOf(spec));
  if (loaded.errors.length > 0) return { ...empty, errors: loaded.errors, messages: [...messages, ...loaded.messages] };
  const store = new MemoryStore();
  const result = await renderPinned(store, { specData: spec, plugins: loaded.plugins });
  const appended = result.errors.length === 0 ? await readTransition(store, null, spec, loaded.plugins) : { files: [], errors: [], logs: {} };
  for (const file of appended.files) store.write(file.path, file.content);
  const logs = mergeLogs(collectLogs(result.reports), appended.logs);
  const errors = [...result.errors, ...appended.errors];
  const base = { logs, messages: [...messages, ...loaded.messages], warnings: findModelWarnings(spec) };
  // A failed render leaves the last good one in place.
  if (errors.length > 0) return { ...empty, ...base, errors };
  const next = new Map(Object.entries(store.snapshot()));
  const before = readFolderTree(options.out);
  const created = [...next.keys()].filter((file) => !before.has(file)).sort();
  const changed = [...next.keys()].filter((file) => before.has(file) && before.get(file) !== next.get(file)).sort();
  const removed = [...before.keys()].filter((file) => !next.has(file)).sort();
  mkdirSync(options.out, { recursive: true });
  writeFileSync(path.join(options.out, DEV_MARKER), 'Written by genara plugin dev, fresh on each render: edits here are lost.\n');
  // Plain files, so the folder holds exactly the render (a DiskStore adds .genara/.gitignore of its own).
  for (const file of [...created, ...changed]) {
    const target = path.join(options.out, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, next.get(file)!);
  }
  for (const file of removed) rmSync(path.join(options.out, file));
  removeEmptyFolders(options.out);
  return { ...empty, ...base, ok: true, created, changed, removed, files: next.size };
}

// The folders a removed file leaves empty; the output folder itself stays.
function removeEmptyFolders(root: string): void {
  const prune = (dir: string): boolean => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) prune(path.join(dir, entry.name));
    const emptied = readdirSync(dir).length === 0;
    if (emptied && dir !== root) rmSync(dir, { recursive: true });
    return emptied;
  };
  prune(root);
}
