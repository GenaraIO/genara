import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { compareVersions, parseManifestV2, parseVersion, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { type LoadedPlugin } from '@genara-io/engine';
import { loadPluginFromBundle } from '@genara-io/engine/runtime';
import { getGenaraHome } from '../home';
import { buildProgramBundle } from './bundle';
import { buildArtifactId, matchPin } from './pins';
import { readRegistryArtifact, readRegistryCatalog, readRegistryVersions, RegistryError, type CatalogRow, type VersionRow } from './registry';

export type LocalSource = { rowId: string | null; location: string; manifest: PluginManifestV2 };

const isPluginDir = (dir: string): boolean => existsSync(path.join(dir, 'plugin.json'));

function readManifestFile(dir: string): PluginManifestV2 | null {
  try {
    const parsed = parseManifestV2(JSON.parse(readFileSync(path.join(dir, 'plugin.json'), 'utf8')));
    return parsed.ok ? parsed.manifest : null;
  } catch {
    return null;
  }
}

/** A directory that is one plugin or a catalog of plugin folders; unreadable parts are skipped. */
export function scanLocalPath(location: string, rowId: string | null = null): LocalSource[] {
  if (!existsSync(location) || !statSync(location).isDirectory()) return [];
  const dirs = isPluginDir(location)
    ? [location]
    : readdirSync(location, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && isPluginDir(path.join(location, entry.name)))
        .map((entry) => path.join(location, entry.name))
        .sort();
  return dirs.flatMap((dir) => {
    const manifest = readManifestFile(dir);
    return manifest ? [{ rowId, location: dir, manifest }] : [];
  });
}

/** The local plugins and the folders they come from; `unavailable` says why none could be read. */
export type LocalPlugins = { sources: LocalSource[]; folders: string[]; unavailable?: string };

/** The plugins of registered folders, in their order; later folders overlay earlier ones of the same id. */
export function collectLocalPlugins(rows: { id: string | null; path: string }[]): LocalPlugins {
  const byId = new Map<string, LocalSource>();
  for (const row of rows) for (const source of scanLocalPath(row.path, row.id)) byId.set(source.manifest.id, source);
  return { sources: [...byId.values()], folders: rows.map((row) => row.path) };
}

/** Everything the local_plugin table points at, with its folders. */
export async function readLocalPlugins(): Promise<LocalPlugins> {
  // Loaded here, not at the top: the command line renders from a spec file without the SQLite driver.
  const { getDb } = await import('../db');
  return collectLocalPlugins(await getDb().localPlugin.findMany({ orderBy: { created_at: 'asc' } }));
}

/** Everything the local_plugin table points at; later rows overlay earlier ones of the same id. */
export async function listLocalSources(): Promise<LocalSource[]> {
  return (await readLocalPlugins()).sources;
}

/**
 * A failed registry read as a failure to report; null for a registry switched off (an empty GENARA_REGISTRY_URL): then
 * the local plugins are all there is, and a plugin none of them is, is not found.
 */
function registryFailure(error: unknown): RegistryError | null {
  if (!(error instanceof RegistryError)) throw error;
  return error.code === 'ERR_REGISTRY_NOT_CONFIGURED' ? null : error;
}

export type CatalogResult = { rows: CatalogRow[]; registryError: RegistryError | null };

const toLocalRow = (source: LocalSource): CatalogRow => ({ ...(source.manifest as unknown as Record<string, unknown>), id: source.manifest.id, version: source.manifest.version, path: source.manifest.id, artifactId: buildArtifactId(source.manifest.id), deprecationNote: null, verified: false, local: true });

/** The registry catalog mirrored, with local plugins laid over the same ids; a down registry shows as registryError. */
export async function readCatalog(): Promise<CatalogResult> {
  const local = await listLocalSources();
  let remote: CatalogRow[] = [];
  let registryError: RegistryError | null = null;
  try {
    remote = await readRegistryCatalog();
  } catch (error) {
    registryError = registryFailure(error);
  }
  const localIds = new Set(local.map((source) => source.manifest.id));
  const mirrored = remote.filter((row) => !localIds.has(row.path ?? row.id)).map((row) => ({ ...row, path: row.path ?? row.id, artifactId: row.artifactId ?? buildArtifactId(row.path ?? row.id) }));
  return { rows: [...local.map(toLocalRow), ...mirrored], registryError };
}

/** The plugin path of a pin or path as given in a URL; an unknown one is taken as it is. */
export async function resolvePluginPath(reference: string): Promise<string> {
  const local = (await listLocalSources()).find((source) => source.manifest.id === reference || buildArtifactId(source.manifest.id) === reference);
  if (local) return local.manifest.id;
  try {
    const row = (await readRegistryCatalog()).find((entry) => (entry.path ?? entry.id) === reference || entry.artifactId === reference);
    if (row) return row.path ?? row.id;
  } catch {
    // The registry may be down; the reference is then taken as the path.
  }
  return reference;
}

// Versions that do not parse sort last.
function compareSemver(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return a ? 1 : b ? -1 : 0;
  return compareVersions(a, b);
}

export type PluginVersions = { versions: VersionRow[]; registryError: RegistryError | null };

/** Local version first, then every version of the registry; the same version counts once, local wins. */
export async function listPluginVersions(pluginPath: string): Promise<PluginVersions> {
  const local = (await listLocalSources()).find((source) => source.manifest.id === pluginPath);
  const rows: VersionRow[] = local ? [{ version: local.manifest.version, publishedAt: statSync(local.location).mtime.toISOString(), yanked: false, deprecationNote: null }] : [];
  let registryError: RegistryError | null = null;
  try {
    for (const row of await readRegistryVersions(buildArtifactId(pluginPath))) if (!rows.some((own) => own.version === row.version)) rows.push(row);
  } catch (error) {
    registryError = registryFailure(error);
  }
  return { versions: rows.sort((left, right) => compareSemver(right.version, left.version)), registryError };
}

/** The newest version that is not yanked; the local plugin's own version when there is one. */
export function pickPinnableVersion(versions: VersionRow[]): string | null {
  return versions.find((row) => !row.yanked)?.version ?? null;
}

/** The nearest node_modules above a directory that holds the plugin SDK, or null. */
function findAncestorModules(start: string): string | null {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (hasSdk(path.join(dir, 'node_modules'))) return path.join(dir, 'node_modules');
    if (path.dirname(dir) === dir) return null;
  }
}

const hasSdk = (nodeModules: string): boolean => existsSync(path.join(nodeModules, '@genara-io', 'plugin-sdk'));

/** The node_modules bare imports of a plugin bundle resolve through; GENARA_NODE_MODULES wins, else the first one found upward. */
export function findNodeModules(): string {
  const configured = process.env.GENARA_NODE_MODULES;
  if (configured) return configured;
  // The npm package of this program keeps its node_modules beside the bundle, not beside node.
  const ownDir = path.dirname(fileURLToPath(import.meta.url));
  for (const start of [process.cwd(), ownDir, path.dirname(process.execPath), path.join(path.dirname(process.execPath), 'app')]) {
    for (let dir = start; ; dir = path.dirname(dir)) {
      if (hasSdk(path.join(dir, 'node_modules'))) return path.join(dir, 'node_modules');
      if (path.dirname(dir) === dir) break;
    }
  }
  return path.join(process.cwd(), 'node_modules');
}

/** A bun to build plugin bundles with: the running one, GENARA_BUN, bun on the PATH, or the compiled program beside the web app. */
export function findBunBinary(): string | null {
  if (process.versions.bun) return process.execPath;
  const candidates = [process.env.GENARA_BUN, ...(process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, 'bun')), path.resolve(process.cwd(), '..', 'genara-oss')];
  return candidates.find((candidate): candidate is string => Boolean(candidate) && existsSync(candidate!)) ?? null;
}

/** One plugin directory as a loaded plugin: always built to a bundle first, so bare imports resolve through one node_modules. */
export async function loadDirectorySource(source: LocalSource, nodeModules: string): Promise<LoadedPlugin> {
  const bun = findBunBinary();
  if (!bun) throw new Error(`${source.manifest.id}: a directory plugin needs bun to be built; set GENARA_BUN or install bun.`);
  const { manifest, bundle } = await buildProgramBundle(source.location, bun);
  // The checkout's own node_modules carry the packages its plugins import (genarajs and the SDK they were built against).
  return loadBundle(manifest, bundle, findAncestorModules(source.location) ?? nodeModules);
}

// A bare import of the host packages inside a bundle: from or import( , then @knochengesichters1/name or @genara-io/name with an optional subpath, or typescript.
const HOST_IMPORT = /(\bfrom\s*|\bimport\s*\(\s*)(["'])((?:@(?:knochengesichters1|genara-io)\/[a-z-]+|typescript)(?:\/[A-Za-z/-]+)?)\2/g;

// Bundles built before a rename import the SDK under an older name; the same code ships under the current ones.
const LEGACY_HOST_PACKAGES: Record<string, string> = {
  '@knochengesichters1/plugin-sdk': '@genara-io/plugin-sdk',
  '@knochengesichters1/project-specification-ts': '@genara-io/model',
  '@genara-io/sdk': '@genara-io/plugin-sdk',
  '@genara-io/sdk-spec': '@genara-io/model',
  '@knochengesichters1/genarajs': '@genara-io/genarajs',
};

/** The specifier under the current package name; a specifier that was never renamed comes back as it is. */
export function renameLegacyHostPackage(specifier: string): string {
  const legacy = Object.keys(LEGACY_HOST_PACKAGES).find((name) => specifier === name || specifier.startsWith(`${name}/`));
  return legacy ? LEGACY_HOST_PACKAGES[legacy]! + specifier.slice(legacy.length) : specifier;
}

// The file a package specifier points to, read from the package's own exports or main; null when it cannot be told.
function resolveHostEntry(specifier: string, nodeModules: string): string | null {
  const parts = specifier.split('/');
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
  const sub = parts.slice(name.split('/').length).join('/');
  const root = path.join(nodeModules, name);
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { main?: string; exports?: Record<string, unknown> | string };
    const pick = (target: unknown): string | null => (typeof target === 'string' ? target : target && typeof target === 'object' ? pick((target as Record<string, unknown>).import ?? (target as Record<string, unknown>).default) : null);
    const entry = sub === '' ? (pick(typeof pkg.exports === 'object' ? pkg.exports['.'] : pkg.exports) ?? pkg.main ?? 'index.js') : pick((pkg.exports as Record<string, unknown> | undefined)?.[`./${sub}`]);
    return entry ? pathToFileURL(path.join(root, entry)).href : null;
  } catch {
    return null;
  }
}

// The compiled program embeds these packages, and a file it imports from disk then cannot resolve them by name; absolute file URLs always work.
export function pinHostImports(bundle: Parameters<typeof loadPluginFromBundle>[1], nodeModules: string): Parameters<typeof loadPluginFromBundle>[1] {
  const files = Object.fromEntries(
    Object.entries(bundle.files).map(([file, base64]) => {
      if (!file.endsWith('.js')) return [file, base64];
      const text = Buffer.from(base64, 'base64').toString('utf8').replace(HOST_IMPORT, (_match, lead: string, quote: string, specifier: string) => {
        const current = renameLegacyHostPackage(specifier);
        const target = resolveHostEntry(current, nodeModules);
        return `${lead}${quote}${target ?? current}${quote}`;
      });
      return [file, Buffer.from(text, 'utf8').toString('base64')];
    }),
  );
  return { ...bundle, files };
}

/** Unpacks a bundle under GENARA_HOME and imports it; the node_modules link is renewed when it points elsewhere. */
export function loadBundle(manifest: PluginManifestV2, bundle: Parameters<typeof loadPluginFromBundle>[1], nodeModules: string): Promise<LoadedPlugin> {
  const runRoot = path.join(getGenaraHome(), 'plugin-run');
  mkdirSync(runRoot, { recursive: true });
  const link = path.join(runRoot, 'node_modules');
  const current = lstatSyncOrNull(link) ? readlinkOrNull(link) : null;
  if (current !== nodeModules) {
    rmSync(link, { force: true });
    symlinkSync(nodeModules, link, 'junction');
  }
  return loadPluginFromBundle(manifest, pinHostImports(bundle, nodeModules), { nodeModules, runRoot, linkNodeModules: false });
}

const lstatSyncOrNull = (target: string) => {
  try {
    return lstatSync(target);
  } catch {
    return null;
  }
};

const readlinkOrNull = (target: string): string | null => {
  try {
    return readlinkSync(target);
  } catch {
    return null;
  }
};

export type WantedPlugin = { id: string; version: string };
export type PluginSet = { plugins: LoadedPlugin[]; errors: string[]; from: Record<string, 'local' | 'registry'>; lines: string[] };

// Where a plugin that was not loaded was looked for among the local ones.
function describeLocalSearch(entry: WantedPlugin, locals: Map<string, LocalSource>, options: LocalSearch): string {
  if (options.unavailable) return `the local plugins were not read (${options.unavailable})`;
  const nameMatch = matchPin(entry.id, [...locals.keys()]);
  const local = locals.get(entry.id) ?? (nameMatch ? locals.get(nameMatch) : undefined);
  if (local) return `the local plugin at ${local.location} is version ${local.manifest.version}`;
  const folders = options.folders ?? [...new Set([...locals.values()].map((source) => source.location))];
  return folders.length > 0 ? `no local plugin has this id (looked in ${folders.join(', ')})` : 'no local plugin folder is registered';
}

// The registry's part of a plugin that was not loaded; a 404 and a switched-off registry mean not found.
function describeRegistryFailure(error: unknown): { notFound: boolean; text: string } {
  if (error instanceof RegistryError && error.code === 'ERR_REGISTRY_NOT_CONFIGURED') return { notFound: true, text: 'the registry is switched off (GENARA_REGISTRY_URL is empty)' };
  return { notFound: error instanceof RegistryError && error.status === 404, text: error instanceof Error ? error.message : String(error) };
}

/** The folders searched and why the local plugins could not be read, for the error of a plugin found nowhere. */
type LocalSearch = { folders?: string[]; unavailable?: string };

/** Loads exactly the wanted plugins: local sources of the same version first, then the registry (cached under GENARA_HOME). */
export async function loadPluginSet(wanted: WantedPlugin[], options: { sources: LocalSource[]; nodeModules?: string } & LocalSearch): Promise<PluginSet> {
  const nodeModules = options.nodeModules ?? findNodeModules();
  const result: PluginSet = { plugins: [], errors: [], from: {}, lines: [] };
  const locals = new Map(options.sources.map((source) => [source.manifest.id, source]));
  const pickSameVersion = (source: LocalSource | undefined, version: string): LocalSource | undefined => (source?.manifest.version === version ? source : undefined);
  for (const entry of wanted) {
    try {
      const local = pickSameVersion(locals.get(entry.id), entry.version);
      if (local) {
        result.plugins.push(await loadDirectorySource(local, nodeModules));
        result.from[entry.id] = 'local';
      } else {
        const pkg = await readRegistryArtifact(buildArtifactId(entry.id), entry.id, entry.version).catch((error: unknown) => {
          const registry = describeRegistryFailure(error);
          throw new Error(`${registry.notFound ? 'not found' : 'not loaded'}; local: ${describeLocalSearch(entry, locals, options)}; registry: ${registry.text}`);
        });
        const parsed = parseManifestV2(pkg.manifest);
        if (!parsed.ok) throw new Error(`invalid manifest: ${parsed.errors.join('; ')}`);
        result.plugins.push(await loadBundle(parsed.manifest, pkg.bundle as Parameters<typeof loadPluginFromBundle>[1], nodeModules));
        result.from[entry.id] = 'registry';
      }
    } catch (error) {
      result.errors.push(`${entry.id}@${entry.version}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return result;
}
