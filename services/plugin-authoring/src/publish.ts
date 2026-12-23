import path from 'node:path';
import { CliError } from '../../../packages/core/src/errors';
import { getRegistryUrl, publishRegistryArtifact, readRegistryCatalog, revokeExchangedToken } from '../../../packages/core/src/plugins/registry';
import { buildProgramBundle, readPluginManifest, scanPluginDirs } from '../../../packages/core/src/plugins/bundle';
import { readPluginIcons } from '../../../packages/core/src/plugins/icons';

export type PublishResult = { ok: boolean; root: string; registry: string | null; published: string[]; unchanged: string[]; failed: string[]; skipped: string[] };

/** Why a folder without a plugin is no mistake of genara's, and the two ways on. */
export const SCAN_HINT =
  'genara plugin publish uploads the plugin of one folder: the folder with its plugin.json. Run it there or name the folder (`genara plugin publish ./zod`). To publish every plugin below a folder, run `genara plugin publish --scan`.';

/** The plugin folders to publish: the one folder, or with scan every plugin below it. */
export function selectPluginDirs(root: string, scan: boolean): { dirs: string[]; skipped: string[] } {
  if (!scan) {
    const read = readPluginManifest(root);
    if (read.ok) return { dirs: [root], skipped: [] };
    if (read.reason === 'no plugin.json') throw new CliError('usage', `${root} has no plugin.json, so there is no plugin to publish`, SCAN_HINT);
    throw new CliError('usage', `${path.join(root, 'plugin.json')} is no plugin manifest genara accepts: ${read.reason}`, 'Fix plugin.json; `genara plugin dev` shows its errors as you edit.');
  }
  const found = scanPluginDirs(root);
  const skipped = found.skipped.map((entry) => `${path.relative(root, entry.dir) || '.'}: ${entry.reason}`);
  if (found.plugins.length === 0) {
    const refused = skipped.length > 0 ? ` ${skipped.length} plugin.json file(s) were refused: ${skipped.join('; ')}.` : '';
    throw new CliError('usage', `no plugin below ${root}`, `A plugin is a folder with a plugin.json genara accepts; folder names do not matter, node_modules, dist and hidden folders are not searched.${refused}`);
  }
  return { dirs: found.plugins, skipped };
}

/** Builds the plugins and uploads each version the registry lacks; runs only when called, never on its own. */
export async function publishCommand(dir = '.', options: { scan?: boolean } = {}): Promise<PublishResult> {
  const root = path.resolve(/*turbopackIgnore: true*/ dir);
  const { dirs, skipped } = selectPluginDirs(root, options.scan === true);

  // Skip what is already live: the registry answers an unchanged version with a different hash as a 409.
  const live = new Map((await readRegistryCatalog()).map((row) => [row.path ?? row.id, row.version]));
  const result: PublishResult = { ok: true, root, registry: getRegistryUrl(), published: [], unchanged: [], failed: [], skipped };
  try {
    await publishEach(root, dirs, live, result);
  } finally {
    // A trusted-publishing run ends its publish token as soon as the uploads are done.
    await revokeExchangedToken();
  }
  result.ok = result.failed.length === 0;
  return result;
}

async function publishEach(root: string, dirs: string[], live: Map<string, string>, result: PublishResult): Promise<void> {
  for (const pluginDir of dirs) {
    const name = path.relative(root, pluginDir) || path.basename(pluginDir);
    try {
      const { manifest, bundle } = await buildProgramBundle(pluginDir);
      if (live.get(manifest.id) === manifest.version) {
        result.unchanged.push(`${manifest.id}@${manifest.version}`);
        continue;
      }
      // The icon files go along, checked here as the registry checks them: a wrong file fails before the upload.
      const answer = await publishRegistryArtifact(manifest, bundle, readPluginIcons(pluginDir, manifest));
      result.published.push(`${answer.path}@${answer.version}`);
    } catch (error) {
      // Every plugin is attempted before giving up: stopping at the first one hides the rest.
      result.failed.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
