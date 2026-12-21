import { spawn } from 'node:child_process';
import { existsSync, readFileSync, watch } from 'node:fs';
import path from 'node:path';

const DEBOUNCE_MS = 120;

/** Calls `onChange` once per burst of edits under `dir`; returns the stop function. */
export function watchPlugin(dir: string, onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(dir, { recursive: true }, (_event, file) => {
    if (!file || file.includes('node_modules') || file.startsWith('dist')) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, DEBOUNCE_MS);
  });

  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}

const hasManifestScript = (dir: string): boolean => {
  const file = path.join(dir, 'package.json');
  if (!existsSync(file)) return false;
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as { scripts?: Record<string, string> };
  return typeof pkg.scripts?.manifest === 'string';
};

/**
 * A manifest kept as code is rebuilt first (the package's `manifest` script), so the author never runs it by hand: with
 * bun when this runs in bun, else with npm. What the script itself runs is the plugin's business.
 */
export async function regenerateManifest(dir: string): Promise<void> {
  if (!hasManifestScript(dir)) return;
  const [program, ...args] = process.versions.bun ? [process.execPath, 'run', 'manifest'] : ['npm', 'run', '--silent', 'manifest'];
  await new Promise<void>((resolve) => {
    const child = spawn(program!, args, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, BUN_BE_BUN: '1' }, shell: process.platform === 'win32' });
    child.once('exit', () => resolve());
    child.once('error', () => resolve());
  });
}
