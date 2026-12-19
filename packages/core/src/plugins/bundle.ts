import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';

const execFileAsync = promisify(execFile);

/** Format 4: the built program plus the files it reads at runtime, base64 per relative path. */
export type ProgramBundle = { formatVersion: 4; entry: string; files: Record<string, string> };

/** Catalog directories that ship a program, in the lexicographic order used everywhere else. */
export function discoverProgramDirs(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('io.'))
    .map((entry) => path.join(root, entry.name))
    .filter((dir) => existsSync(path.join(dir, 'src', 'apply.ts')))
    .sort();
}

/**
 * The bun that builds: this process when it is bun (`bun …` or a compiled genara, which BUN_BE_BUN turns into bun), else
 * the bun on the PATH. Under node (genara installed with npm) process.execPath is node, which cannot build.
 */
const findBun = (): string => (process.versions.bun ? process.execPath : 'bun');

/**
 * --target node, not bun: the runtime that imports these bundles is the service image, and that
 * is distroless nodejs24 running `node dist/main`. A bun-targeted bundle dies there with
 * "__require is not a function" (measured 2026-09-02).
 */
export async function buildProgramBundle(
  pluginDir: string,
  bunBin = findBun(),
): Promise<{ manifest: PluginManifestV2; bundle: ProgramBundle }> {
  const parsed = parseManifestV2(
    JSON.parse(readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8')),
  );
  if (!parsed.ok) throw new Error(`${pluginDir}: ${parsed.errors.join('; ')}`);
  const manifest = parsed.manifest;

  const outDir = mkdtempSync(path.join(tmpdir(), 'genara-bundle-'));
  try {
    const outFile = path.join(outDir, 'plugin.js');
    // --external on the host API: `engines.genara` is a range against the HOST's SDK version,
    // so freezing a copy into every bundle contradicts the field that governs compatibility.
    // Measured on io.genara.prettier: 9093 KB inlined against 0.9 KB external — inlined, one
    // artifact was 12 MB of base64 and /publish answered 413. Same flags as
    // code-generator-service/src/orchestrator/bundle.ts; die beiden wandern zusammen.
    await execFileAsync(bunBin, [
      'build',
      path.join(pluginDir, manifest.main),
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
    ], { env: { ...process.env, BUN_BE_BUN: '1' } }).catch((error: NodeJS.ErrnoException) => {
      throw error.code === 'ENOENT' ? new Error(`building a plugin needs bun: ${bunBin} was not found (https://bun.sh)`) : error;
    });

    const files: Record<string, string> = {
      'dist/plugin.js': readFileSync(outFile).toString('base64'),
    };
    return { manifest, bundle: { formatVersion: 4, entry: 'dist/plugin.js', files } };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
