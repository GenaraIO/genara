import { parseManifestV2, sha256, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { canonicalJson } from '@genara-io/engine';
import type { ProgramBundle } from '@genara-io/engine/runtime';

/** One plugin as a single file: manifest, built program and the checksum of both. */
export type PluginArchive = { archiveFormat: 1; manifest: PluginManifestV2; bundle: ProgramBundle; sha256: string };

const digestOf = (manifest: PluginManifestV2, bundle: ProgramBundle): string => sha256(canonicalJson({ manifest, bundle }));

export const packArchive = (manifest: PluginManifestV2, bundle: ProgramBundle): PluginArchive => ({
  archiveFormat: 1,
  manifest,
  bundle,
  sha256: digestOf(manifest, bundle),
});

/** How an export names a plugin that came from disk instead of the registry. */
export const localPin = (archive: Pick<PluginArchive, 'sha256'>): string => `local:${archive.sha256}`;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses and checks an archive; the checksum must match what is inside, so a file edited after packing is refused. */
export function readArchive(text: string): PluginArchive {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('not a plugin archive: the file is not JSON');
  }
  if (!isRecord(raw) || raw.archiveFormat !== 1) throw new Error('not a plugin archive: archiveFormat 1 expected');

  const parsed = parseManifestV2(raw.manifest);
  if (!parsed.ok) throw new Error(`plugin archive has an invalid manifest: ${parsed.errors.join('; ')}`);

  const bundle = raw.bundle;
  if (!isRecord(bundle) || bundle.formatVersion !== 4 || typeof bundle.entry !== 'string' || !isRecord(bundle.files)) {
    throw new Error('plugin archive has no program bundle (formatVersion 4 expected)');
  }

  const archive: PluginArchive = { archiveFormat: 1, manifest: parsed.manifest, bundle: bundle as ProgramBundle, sha256: String(raw.sha256) };
  if (digestOf(archive.manifest, archive.bundle) !== archive.sha256) {
    throw new Error(`plugin archive checksum does not match its content: ${parsed.manifest.id}`);
  }
  return archive;
}
