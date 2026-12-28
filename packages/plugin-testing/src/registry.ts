import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { LoadedPlugin } from '@genara-io/engine';
import { loadPluginFromBundle, type ProgramBundle } from '@genara-io/engine/runtime';
import { parseManifestV2 } from '@genara-io/plugin-sdk';

export const DEFAULT_REGISTRY_URL = 'https://registry.genara.io';

/** One catalog row: the latest listed version of a plugin, its manifest spread into the row. */
export type RegistryCatalogRow = Record<string, unknown> & { id: string; version: string; path: string; artifactId: string };

/** What names one pinned version: the plugin id, the artifact id the routes take, the display path the cache uses. */
export type RegistryPin = { id: string; artifactId: string; path: string; version: string };

/** What the registry serves for one pinned version: the manifest and the built program. */
export type RegistryArtifact = {
  packageVersion: number;
  manifest: Record<string, unknown> & { id: string; version: string };
  bundle: ProgramBundle;
};

export type RegistryFetch = (input: string, init?: RequestInit) => Promise<Response>;

const realFetch: RegistryFetch = (input, init) => fetch(input, init);
let fetchImpl: RegistryFetch = realFetch;

/** Replaces the network for a test; null puts fetch back. */
export const setRegistryFetch = (impl: RegistryFetch | null): void => {
  fetchImpl = impl ?? realFetch;
};

// Trailing slashes only.
const TRAILING_SLASHES = /\/+$/;

export const getRegistryUrl = (): string => process.env.GENARA_REGISTRY_URL?.trim().replace(TRAILING_SLASHES, '') || DEFAULT_REGISTRY_URL;

export const getGenaraHome = (): string => process.env.GENARA_HOME ?? path.join(homedir(), '.genara');

type Credentials = { pat?: string; sessionId?: string };

const readCredentials = (): Credentials | null => {
  const file = path.join(getGenaraHome(), 'credentials.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Credentials;
  } catch {
    return null;
  }
};

/** GENARA_REGISTRY_TOKEN first (CI); else what `genara login` stored under GENARA_HOME: a PAT as bearer, a session as the front-door cookie. */
export function buildRegistryAuth(): Record<string, string> {
  const token = process.env.GENARA_REGISTRY_TOKEN?.trim();
  if (token) return { authorization: `Bearer ${token}` };
  const credentials = readCredentials();
  if (credentials?.pat) return { authorization: `Bearer ${credentials.pat}` };
  if (credentials?.sessionId) return { cookie: `__Host-sessionId=${credentials.sessionId}` };
  return {};
}

/** The signed-in route with credentials, else /public, which lists only listed and seeded plugins. */
export const buildReadRoute = (route: string, auth: Record<string, string> = buildRegistryAuth()): string =>
  Object.keys(auth).length > 0 ? route : `/public${route}`;

async function requestRegistry(route: string): Promise<unknown> {
  const base = getRegistryUrl();
  const auth = buildRegistryAuth();
  const url = `${base}${buildReadRoute(route, auth)}`;
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { accept: 'application/json', ...auth }, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new Error(`registry ${base} is not reachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) throw new Error(`registry answered ${response.status} for ${url}`);
  return response.json();
}

const encodeArtifactId = (artifactId: string): string => artifactId.split('/').map(encodeURIComponent).join('/');

const isCatalogRow = (row: unknown): row is RegistryCatalogRow =>
  typeof row === 'object' && row !== null && typeof (row as RegistryCatalogRow).id === 'string' && typeof (row as RegistryCatalogRow).version === 'string' && typeof (row as RegistryCatalogRow).path === 'string' && typeof (row as RegistryCatalogRow).artifactId === 'string';

/** The catalog as the registry lists it for the caller: one row per plugin, its latest version. */
export async function readRegistryCatalog(): Promise<RegistryCatalogRow[]> {
  const rows = await requestRegistry('/catalog');
  if (!Array.isArray(rows)) throw new Error('the registry catalog is not a list');
  return rows.filter(isCatalogRow);
}

/** The entry of one plugin id; a plugin the list does not hold is an error, never a silent skip. */
export function findRegistryPin<T extends { id: string }>(pins: T[], id: string): T {
  const pin = pins.find((entry) => entry.id === id);
  if (!pin) throw new Error(`plugin ${id} is not in the registry catalog`);
  return pin;
}

const FILE = 'file:';

/** The folder a `file:` pin names; undefined for a version. */
const readPinFolder = (version: string): string | undefined => (version.startsWith(FILE) ? version.slice(FILE.length) : undefined);

/**
 * Fixed versions, plugin id to version, as pins: the catalog names each plugin's artifact id and path.
 * `file:<folder>` instead of a version pins the plugin's source folder, relative to `base`; such a pin never asks the registry.
 */
export async function resolveRegistryPins(versions: Record<string, string>, catalog?: RegistryCatalogRow[], base: string = process.cwd()): Promise<RegistryPin[]> {
  const entries = Object.entries(versions);
  const rows = catalog ?? (entries.every(([, version]) => readPinFolder(version) !== undefined) ? [] : await readRegistryCatalog());
  return entries.map(([id, version]) => {
    const folder = readPinFolder(version);
    if (folder !== undefined) return { id, artifactId: id, path: id, version: `${FILE}${path.resolve(base, folder)}` };
    const row = findRegistryPin(rows, id);
    return { id, artifactId: row.artifactId, path: row.path, version };
  });
}

const buildCacheFile = (pluginPath: string, version: string): string => path.join(getGenaraHome(), 'plugins', ...pluginPath.split('/'), version, 'artifact.json');

const isArtifact = (pkg: unknown): pkg is RegistryArtifact =>
  typeof pkg === 'object' && pkg !== null && typeof (pkg as RegistryArtifact).manifest === 'object' && typeof (pkg as RegistryArtifact).bundle === 'object';

/** The manifest of a plugin's source folder; it has no built program, loadRegistryPlugin() imports its `main` instead. */
function readFolderArtifact(folder: string): RegistryArtifact {
  const manifest = JSON.parse(readFileSync(path.join(folder, 'plugin.json'), 'utf8')) as RegistryArtifact['manifest'];
  return { packageVersion: 1, manifest, bundle: { formatVersion: 4, entry: '', files: {} } };
}

/** One pinned version: the cache under GENARA_HOME first (shared with the CLI), then the registry, whose answer is cached. */
export async function readRegistryArtifact(row: Omit<RegistryPin, 'id'>): Promise<RegistryArtifact> {
  const folder = readPinFolder(row.version);
  if (folder !== undefined) return readFolderArtifact(folder);
  const file = buildCacheFile(row.path, row.version);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as RegistryArtifact;
  const pkg = await requestRegistry(`/artifacts/${encodeArtifactId(row.artifactId)}/${encodeURIComponent(row.version)}`);
  if (!isArtifact(pkg)) throw new Error(`the artifact ${row.path}@${row.version} has no manifest or bundle`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(pkg), 'utf8');
  return pkg;
}

export type RegistryLoadOptions = {
  /** The node_modules the bundle's bare imports (the SDK, the template engine) resolve through; default: findHostNodeModules(). */
  nodeModules?: string;
};

/** The nearest node_modules at or above a directory that holds @genara-io/plugin-sdk; a hoisted workspace keeps it at its root. */
export function findHostNodeModules(start: string = process.cwd()): string {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'node_modules', '@genara-io', 'plugin-sdk'))) return path.join(dir, 'node_modules');
    if (path.dirname(dir) === dir) return path.join(path.resolve(start), 'node_modules');
  }
}

// Under the unit's own node_modules: the link inside always points at that unit, so two units never share a stale one.
const buildRunRoot = (nodeModules: string): string => path.join(nodeModules, '.cache', 'genara-plugin-run');

/** The plugin behind a catalog row, unpacked and imported; apply() runs in this process. */
export async function loadRegistryPlugin(row: Omit<RegistryPin, 'id'>, options: RegistryLoadOptions = {}): Promise<LoadedPlugin> {
  const artifact = await readRegistryArtifact(row);
  const parsed = parseManifestV2(artifact.manifest);
  if (!parsed.ok) throw new Error(`${row.path}@${row.version}: ${parsed.errors.join('\n')}`);
  const folder = readPinFolder(row.version);
  if (folder !== undefined) {
    const { default: module } = (await import(path.join(folder, parsed.manifest.main))) as { default: LoadedPlugin['module'] };
    return { manifest: parsed.manifest, module };
  }
  const nodeModules = options.nodeModules ?? findHostNodeModules();
  return loadPluginFromBundle(parsed.manifest, artifact.bundle, { nodeModules, runRoot: buildRunRoot(nodeModules) });
}

/** A plugin with its manifest dependencies, dependencies first, each once: the order a stack runs in. */
export async function loadRegistryStack(pins: RegistryPin[], id: string, options: RegistryLoadOptions = {}, seen: Set<string> = new Set<string>()): Promise<LoadedPlugin[]> {
  if (seen.has(id)) return [];
  seen.add(id);
  const pin = findRegistryPin(pins, id);
  const artifact = await readRegistryArtifact(pin);
  const dependencies: LoadedPlugin[] = [];
  for (const dependency of Object.keys((artifact.manifest.dependencies as Record<string, string> | undefined) ?? {})) {
    dependencies.push(...(await loadRegistryStack(pins, dependency, options, seen)));
  }
  return [...dependencies, await loadRegistryPlugin(pin, options)];
}

const pinFiles = new Map<string, Promise<RegistryPin[]>>();
const pinned = new Map<string, Promise<LoadedPlugin>>();

/** One plugin at the version a pin file names (plugin id to version, or to `file:<folder>` relative to the pin file, JSON); each file and plugin is read once per process. */
export function loadPinnedPlugin(pinsFile: string, id: string, options: RegistryLoadOptions = {}): Promise<LoadedPlugin> {
  const file = path.resolve(pinsFile);
  const key = `${file}#${id}`;
  let plugin = pinned.get(key);
  if (!plugin) {
    let pins = pinFiles.get(file);
    if (!pins) {
      pins = resolveRegistryPins(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>, undefined, path.dirname(file));
      pinFiles.set(file, pins);
    }
    plugin = pins.then((list) => loadRegistryPlugin(findRegistryPin(list, id), { nodeModules: options.nodeModules ?? findHostNodeModules(path.dirname(file)) }));
    pinned.set(key, plugin);
  }
  return plugin;
}
