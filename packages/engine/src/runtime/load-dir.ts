import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LoadedPlugin } from '../kernel/apply';
import type { PluginModule } from '@genara-io/plugin-sdk';
import { parseManifestV2 } from '@genara-io/plugin-sdk';

/** One plugin from a directory holding its plugin.json and the program its `main` names. */
export async function loadPluginDir(dir: string): Promise<LoadedPlugin> {
  const manifestPath = path.join(dir, 'plugin.json');
  const parsed = parseManifestV2(JSON.parse(readFileSync(manifestPath, 'utf8')));
  if (!parsed.ok) throw new Error(`${manifestPath}: ${parsed.errors.join('; ')}`);

  const entry = path.join(dir, parsed.manifest.main);
  if (!existsSync(entry)) throw new Error(`${parsed.manifest.id}: ${parsed.manifest.main} does not exist`);

  const imported = (await import(/* turbopackIgnore: true */ pathToFileURL(entry).href)) as {
    default?: PluginModule;
    apply?: PluginModule['apply'];
  };
  const module = imported.default ?? (imported.apply ? { apply: imported.apply } : undefined);
  if (!module || typeof module.apply !== 'function') {
    throw new Error(`${parsed.manifest.id}: ${parsed.manifest.main} exports no apply()`);
  }
  return { manifest: parsed.manifest, module };
}

/** Every plugin directory directly under `root` (one with a plugin.json), in name order. */
export async function loadPluginsFrom(root: string): Promise<LoadedPlugin[]> {
  const dirs = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(root, entry.name, 'plugin.json')))
    .map((entry) => entry.name)
    .sort();
  const plugins: LoadedPlugin[] = [];
  for (const name of dirs) plugins.push(await loadPluginDir(path.join(root, name)));
  return plugins;
}
