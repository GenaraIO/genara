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

/** A manifest kept as code is rebuilt first (`bun run manifest`), so the author never runs it by hand. */
export async function regenerateManifest(dir: string): Promise<void> {
  if (!hasManifestScript(dir)) return;
  await Bun.spawn([process.execPath, 'run', 'manifest'], { cwd: dir, stdout: 'ignore', stderr: 'inherit', env: { ...process.env, BUN_BE_BUN: '1' } }).exited;
}
