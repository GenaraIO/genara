// Builds every catalog plugin under plugins/ into the body the registry's /publish takes, one file per plugin:
//   bun scripts/build-catalog.ts [out-dir] [plugins-dir]   (default dist/catalog and plugins)
// The upload is a separate step (.github/workflows/catalog-publish.yml): the job that holds the registry token runs
// no code of this repository and installs nothing, it only posts these files.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildProgramBundle, scanPluginDirs } from '../packages/core/src/plugins/bundle';
import { readPluginIcons } from '../packages/core/src/plugins/icons';

const root = path.resolve(import.meta.dir, '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'dist', 'catalog'));
const pluginsDir = path.resolve(process.argv[3] ?? path.join(root, 'plugins'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const failed: string[] = [];
// The plugins as `genara plugin publish --scan plugins` finds them: each folder with a plugin.json genara accepts.
const scan = scanPluginDirs(pluginsDir);
for (const { dir, reason } of scan.skipped) console.warn(`skipped ${path.relative(root, dir)}: ${reason}`);
for (const dir of scan.plugins) {
  try {
    const { manifest, bundle } = await buildProgramBundle(dir);
    const file = path.join(out, `${path.basename(dir)}.json`);
    // The icon files the manifest names travel in the body, checked as the registry checks them.
    writeFileSync(file, JSON.stringify({ version: manifest.version, manifest, bundle, ...readPluginIcons(dir, manifest) }));
    console.log(`built ${manifest.id}@${manifest.version}`);
  } catch (error) {
    // Every plugin is attempted before giving up, as genara plugin publish does.
    failed.push(`${path.basename(dir)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed.length > 0) {
  console.error(failed.join('\n'));
  process.exit(1);
}
