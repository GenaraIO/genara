import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildProgramBundle } from '../../../packages/core/src/plugins/bundle';
import { localPin, packArchive, readArchive } from '../../../packages/core/src/plugins/archive';
import { isTrusted, trust } from '../../../packages/core/src/plugins/trust';

export type PackResult = { id: string; version: string; pin: string; file: string };

/** Builds one plugin directory into an archive file. */
export async function pluginPackCommand(dir: string, out?: string): Promise<PackResult> {
  const { manifest, bundle } = await buildProgramBundle(path.resolve(dir));
  const archive = packArchive(manifest, bundle);
  // A path id such as genara/zod has a slash; every slash becomes a dash so the default name is one file.
  const file = path.resolve(/*turbopackIgnore: true*/ out ?? `${manifest.id.replace(/\//g, '-')}-${manifest.version}.genara-plugin.json`);
  writeFileSync(file, `${JSON.stringify(archive, null, 2)}\n`, 'utf8');
  return { id: manifest.id, version: manifest.version, pin: localPin(archive), file };
}

export type TrustResult = { id: string; version: string; pin: string; vendor: string; ownedPaths: string[]; trusted: boolean; alreadyTrusted: boolean };

/** Shows what an archive is and trusts it only when `confirm` says yes; without a yes nothing is trusted. */
export async function pluginTrustCommand(file: string, confirm: (summary: TrustResult) => Promise<boolean>): Promise<TrustResult> {
  const archive = readArchive(readFileSync(path.resolve(file), 'utf8'));
  const { manifest } = archive;
  const summary: TrustResult = { id: manifest.id, version: manifest.version, pin: localPin(archive), vendor: manifest.vendor, ownedPaths: manifest.ownedPaths, trusted: false, alreadyTrusted: isTrusted(manifest.id, archive.sha256) };
  if (summary.alreadyTrusted) return { ...summary, trusted: true };
  if (!(await confirm(summary))) return summary;
  trust(manifest.id, archive.sha256);
  return { ...summary, trusted: true };
}
