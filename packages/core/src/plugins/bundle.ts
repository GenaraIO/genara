import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';

const execFileAsync = promisify(execFile);

/** Format 4: the built program plus the files it reads at runtime, base64 per relative path. */
export type ProgramBundle = { formatVersion: 4; entry: string; files: Record<string, string> };

/** What a folder's plugin.json says: a manifest genara accepts, or why not. */
export type PluginManifestRead = { ok: true; manifest: PluginManifestV2 } | { ok: false; reason: string };

/** The manifest of a plugin folder: its plugin.json, parsed and checked; the folder's name says nothing. */
export function readPluginManifest(dir: string): PluginManifestRead {
  const file = path.join(dir, 'plugin.json');
  if (!existsSync(file)) return { ok: false, reason: 'no plugin.json' };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { ok: false, reason: `plugin.json is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const parsed = parseManifestV2(raw);
  return parsed.ok ? { ok: true, manifest: parsed.manifest } : { ok: false, reason: parsed.errors.join('; ') };
}

/** Folders a scan never enters: installed packages, build output, version control and other hidden folders. */
// Folders a scan never enters: installed packages, build output, and tests, whose fixtures are no plugins to publish.
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'tests', 'test', '__tests__', 'fixtures', '__fixtures__']);

export type PluginScan = { plugins: string[]; skipped: { dir: string; reason: string }[] };

/**
 * Every plugin below root, as npm finds packages: a folder with a plugin.json genara accepts. A plugin's own folders are
 * not searched (its test fixtures may carry plugin.json files); a plugin.json genara refuses is listed with the reason.
 */
const declaresManifest = (file: string): boolean => {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof raw === 'object' && raw !== null && 'manifestVersion' in raw;
  } catch {
    return true;
  }
};

export function scanPluginDirs(root: string): PluginScan {
  const scan: PluginScan = { plugins: [], skipped: [] };
  const visit = (dir: string): void => {
    // A plugin.json without manifestVersion belongs to something else (translations, other tools): not reported.
    if (existsSync(path.join(dir, 'plugin.json')) && declaresManifest(path.join(dir, 'plugin.json'))) {
      const read = readPluginManifest(dir);
      if (read.ok) {
        scan.plugins.push(dir);
        return;
      }
      scan.skipped.push({ dir, reason: read.reason });
    }
    const children = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => entry.name)
      .sort();
    for (const child of children) visit(path.join(dir, child));
  };
  visit(path.resolve(root));
  return scan;
}

/**
 * The bun that builds: this process when it is bun (`bun …` or a compiled genara, which BUN_BE_BUN turns into bun), else
 * the bun on the PATH. Under node (genara installed with npm) process.execPath is node, which cannot build.
 */
const findBun = (): string => (process.versions.bun ? process.execPath : 'bun');

// A module comment of bun that climbs out of the plugin folder into a node_modules, e.g. "// ../../node_modules/yaml/x.js":
// the climb depends on where the folder sits, so it becomes "// node_modules/yaml/x.js".
const OUTSIDE_MODULE = /^\/\/ (?:\.\.\/)+(?:[^\n]*?\/)?node_modules\//gm;

/** The bundle text without the parts that depend on where the plugin folder sits. */
export const normalizeModulePaths = (text: string): string => text.replace(OUTSIDE_MODULE, '// node_modules/');

/**
 * --target node, not bun: the runtime that imports these bundles is the service image, and that
 * is distroless nodejs24 running `node dist/main`. A bun-targeted bundle dies there with
 * "__require is not a function" (measured 2026-09-02).
 */
export async function buildProgramBundle(
  pluginDir: string,
  bunBin = findBun(),
): Promise<{ manifest: PluginManifestV2; bundle: ProgramBundle }> {
  const read = readPluginManifest(pluginDir);
  if (!read.ok) throw new Error(`${pluginDir}: ${read.reason}`);
  const manifest = read.manifest;

  const outDir = mkdtempSync(path.join(tmpdir(), 'genara-bundle-'));
  try {
    const outFile = path.join(outDir, 'plugin.js');
    // --external on the host API: `engines.genara` is a range against the HOST's SDK version,
    // so freezing a copy into every bundle contradicts the field that governs compatibility.
    // Measured on io.genara.prettier: 9093 KB inlined against 0.9 KB external — inlined, one
    // artifact was 12 MB of base64 and /publish answered 413.
    // Run in the plugin folder: bun names each module by its path from the working directory, and the registry
    // fingerprints these bytes, so a patch built from another folder would count as changed output.
    await execFileAsync(bunBin, [
      'build',
      `./${path.normalize(manifest.main)}`,
      '--target',
      'node',
      '--external',
      '@knochengesichters1/*',
      '--external',
      '@genara-io/*',
      // typescript gehoert dem SDK, nicht dem Plugin: auth-guard und swagger importieren es
      // direkt fuer AST-Arbeit und trugen sonst 8,4 MB mit sich. Der Host haelt es zur Laufzeit.
      '--external',
      'typescript',
      '--outfile',
      outFile,
    ], { cwd: pluginDir, env: { ...process.env, BUN_BE_BUN: '1' } }).catch((error: NodeJS.ErrnoException) => {
      throw error.code === 'ENOENT' ? new Error(`building a plugin needs bun: ${bunBin} was not found (https://bun.sh)`) : error;
    });

    const files: Record<string, string> = {
      'dist/plugin.js': Buffer.from(normalizeModulePaths(readFileSync(outFile, 'utf8'))).toString('base64'),
    };
    return { manifest, bundle: { formatVersion: 4, entry: 'dist/plugin.js', files } };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
