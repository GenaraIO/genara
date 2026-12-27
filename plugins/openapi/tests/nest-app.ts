import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';

export type RunningApp = { base: string; stop(): Promise<void> };

export const findFreePort = (): Promise<number> =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** Writes the files of a service to a folder; `change` may put code of the test into one. */
export function writeApp(store: MemoryStore, name: string, folder: string, change = (_path: string, source: string): string => source): void {
  const root = `services/${name}/`;
  for (const path of store.list().filter((each) => each.startsWith(root))) {
    const target = join(folder, path.slice(root.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, change(path, store.read(path)!));
  }
}

/** Waits until an app answers and returns how to stop it; one that ends before throws with what it said. */
export async function awaitApp(app: Bun.Subprocess<'ignore', 'pipe', 'pipe'>, base: string, clean: () => void = () => undefined): Promise<RunningApp> {
  for (let i = 0; i < 600 && app.exitCode === null && !(await fetch(base).then(() => true, () => false)); i++) await Bun.sleep(100);
  const stop = async (): Promise<void> => {
    app.kill();
    await app.exited;
    clean();
  };
  if (app.exitCode !== null) {
    const output = (await new Response(app.stdout).text()) + (await new Response(app.stderr).text());
    await stop();
    throw new Error(output);
  }
  return { base, stop };
}

// An empty method of a generated service: captures its head up to the brace.
const EMPTY_METHOD = /^( {2}async .*) \{\}$/gm;

/** Builds a service with `nest build`, as its image does, and starts it: the types come into the document while it builds. */
export async function startNestApp(store: MemoryStore, name: string, env: Record<string, string>): Promise<RunningApp> {
  // Below the plugin, so the app finds the packages of the plugin.
  const folder = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
  const clean = (): void => rmSync(folder, { recursive: true, force: true });
  writeApp(store, name, folder, (path, source) => (path.endsWith('.service.ts') ? source.replace(EMPTY_METHOD, '$1 { return undefined as never; }') : source));
  const build = Bun.spawnSync([process.execPath, Bun.resolveSync('@nestjs/cli/bin/nest.js', import.meta.dir), 'build'], { cwd: folder });
  if (build.exitCode !== 0) {
    clean();
    throw new Error(`${build.stdout.toString()}${build.stderr.toString()}`);
  }
  const port = await findFreePort();
  const app = Bun.spawn([process.execPath, 'dist/src/main.js'], { cwd: folder, env: { PATH: process.env.PATH, PORT: String(port), ...env }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  return awaitApp(app, `http://localhost:${port}`, clean);
}
