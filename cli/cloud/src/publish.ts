import path from 'node:path';
import { getRegistryUrl, publishRegistryArtifact, readRegistryCatalog } from '../../../packages/core/src/plugins/registry';
import { buildProgramBundle, discoverProgramDirs } from '../../../packages/core/src/plugins/bundle';

export type PublishResult = { ok: boolean; root: string; registry: string | null; published: string[]; unchanged: string[]; failed: string[] };

/** Pushes the local plugin catalog into the registry; runs only when called, never on its own. */
export async function publishCommand(catalogDir = 'plugins'): Promise<PublishResult> {
  const root = path.resolve(/*turbopackIgnore: true*/ catalogDir);
  const dirs = discoverProgramDirs(root);
  if (dirs.length === 0) throw new Error(`no catalog plugins under ${root}`);

  // Skip what is already live: the registry answers an unchanged version with a different hash as a 409.
  const live = new Map((await readRegistryCatalog()).map((row) => [row.path ?? row.id, row.version]));
  const result: PublishResult = { ok: true, root, registry: getRegistryUrl(), published: [], unchanged: [], failed: [] };
  for (const dir of dirs) {
    const name = path.basename(dir);
    try {
      const { manifest, bundle } = await buildProgramBundle(dir);
      if (live.get(manifest.id) === manifest.version) {
        result.unchanged.push(`${manifest.id}@${manifest.version}`);
        continue;
      }
      const answer = await publishRegistryArtifact(manifest, bundle);
      result.published.push(`${answer.path}@${answer.version}`);
    } catch (error) {
      // Every plugin is attempted before giving up: stopping at the first one hides the rest.
      result.failed.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  result.ok = result.failed.length === 0;
  return result;
}
