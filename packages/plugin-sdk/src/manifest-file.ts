import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PluginManifestInput } from './manifest.js';

// plugin.json as a build output of src/manifest.ts: the generator, the registry and the frontend
// keep reading JSON, the author only ever writes TypeScript.

export const MANIFEST_SOURCE = 'src/manifest.ts';

export const renderManifestJson = (manifest: PluginManifestInput): string =>
  `${JSON.stringify(manifest, null, 2)}\n`;

export async function loadManifestSource(dir: string): Promise<PluginManifestInput> {
  const file = path.join(dir, MANIFEST_SOURCE);
  if (!existsSync(file)) throw new Error(`${file} not found`);

  const module = (await import(pathToFileURL(file).href)) as { default?: PluginManifestInput };
  if (!module.default) {
    throw new Error(`${MANIFEST_SOURCE} has no default export — end it with \`export default defineManifest({ … })\``);
  }
  return module.default;
}

export async function writeManifestFile(dir: string): Promise<string> {
  const target = path.join(dir, 'plugin.json');
  writeFileSync(target, renderManifestJson(await loadManifestSource(dir)));
  return target;
}

/** Byte comparison: the committed file must be exactly what `writeManifestFile` would write. */
export async function manifestFileInSync(dir: string): Promise<boolean> {
  const target = path.join(dir, 'plugin.json');
  const committed = existsSync(target) ? readFileSync(target, 'utf8') : '';
  return committed === renderManifestJson(await loadManifestSource(dir));
}

export async function assertManifestInSync(dir: string): Promise<void> {
  if (!(await manifestFileInSync(dir))) {
    throw new Error(`${path.join(dir, 'plugin.json')} is stale — run \`bun run manifest\``);
  }
}

/** `genara-plugin-manifest [dir] [--check]`; returns the exit code. */
export async function runManifestCli(
  argv: readonly string[],
  log: (line: string) => void = console.log,
): Promise<number> {
  const dir = path.resolve(argv.find((arg) => !arg.startsWith('--')) ?? '.');
  try {
    if (!argv.includes('--check')) {
      log(`wrote ${await writeManifestFile(dir)}`);
      return 0;
    }
    if (await manifestFileInSync(dir)) {
      log('plugin.json is up to date');
      return 0;
    }
    log('plugin.json is stale — run `bun run manifest`');
    return 1;
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
