import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { type LoadedPlugin } from '@genara-io/engine';

export const CATALOG: string = resolve(import.meta.dir, '../..');

/** Every catalog directory with a manifest, sorted; a new plugin is picked up without touching the checks. */
export const listPluginIds = (): string[] =>
  readdirSync(CATALOG)
    .filter((dir) => dir.startsWith('io.genara.') && existsSync(join(CATALOG, dir, 'plugin.json')))
    .sort();

// The directory keeps the npm name io.genara.<name>; a manifest id is the path genara/<name>.
// Takes "genara/zod" or "io.genara.zod" and returns "io.genara.zod"; anything else is returned unchanged.
export const dirOf = (id: string): string => id.replace(/^genara\//, 'io.genara.');

export function readManifest(rawId: string): PluginManifestV2 {
  const id = dirOf(rawId);
  const parsed = parseManifestV2(JSON.parse(readFileSync(join(CATALOG, id, 'plugin.json'), 'utf8')));
  if (!parsed.ok) throw new Error(`${id}: ${parsed.errors.join('; ')}`);
  return parsed.manifest;
}

const loaded = new Map<string, LoadedPlugin>();

export async function loadPlugin(rawId: string): Promise<LoadedPlugin> {
  const id = dirOf(rawId);
  const known = loaded.get(id);
  if (known) return known;
  const module = (await import(join(CATALOG, id, 'src/apply.ts'))).default;
  const plugin = { manifest: readManifest(id), module } as LoadedPlugin;
  loaded.set(id, plugin);
  return plugin;
}

/** The plugin with everything it hard-depends on, transitively; the kernel orders them itself. */
export async function loadStack(rawId: string, seen = new Set<string>()): Promise<LoadedPlugin[]> {
  const id = dirOf(rawId);
  if (seen.has(id)) return [];
  seen.add(id);
  const plugin = await loadPlugin(id);
  const dependencies: LoadedPlugin[] = [];
  for (const dependency of Object.keys(plugin.manifest.dependencies ?? {}))
    dependencies.push(...(await loadStack(dependency, seen)));
  return [...dependencies, plugin];
}
