import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// genara has one version: the core and the official extensions are built and released together, and share cli-kit.
// This sets it in every command line service (services/<name>/package.json with "genara"), or prints it.
//
//   bun scripts/cli-version.ts            the version, and whether every service has it
//   bun scripts/cli-version.ts 0.3.0      sets it everywhere

const root = resolve(import.meta.dir, '..');
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The package.json of every command line service, with its version. */
export function readCliVersions(base = root): { file: string; version: string }[] {
  const services = join(base, 'services');
  return readdirSync(services).flatMap((dir) => {
    const file = join(services, dir, 'package.json');
    if (!existsSync(file)) return [];
    const json = JSON.parse(readFileSync(file, 'utf8')) as { version?: string; genara?: { package?: string } };
    return json.genara?.package ? [{ file, version: json.version ?? '' }] : [];
  });
}

if (import.meta.main) {
  const next = process.argv[2];
  const all = readCliVersions();
  if (!next) {
    const versions = [...new Set(all.map((entry) => entry.version))];
    console.log(versions.length === 1 ? versions[0] : `differs: ${all.map((entry) => `${entry.file}=${entry.version}`).join(', ')}`);
    process.exit(versions.length === 1 ? 0 : 1);
  }
  if (!SEMVER.test(next)) throw new Error(`${next} is no version like 0.3.0`);
  for (const { file } of all) {
    const text = readFileSync(file, 'utf8');
    // The first "version" is the package's own; the rest of the file keeps its form.
    writeFileSync(file, text.replace(/"version":\s*"[^"]*"/, `"version": "${next}"`));
  }
  console.log(`genara ${next} in ${all.length} services`);
}
