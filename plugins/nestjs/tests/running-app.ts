import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';

export type RunningApp = { base: string; folder: string; stop(): Promise<void> };

const findFreePort = (): Promise<number> =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** Starts a rendered app; `logic` replaces files of it, such as the empty methods of a service. */
export async function startApp(store: MemoryStore, name: string, env: Record<string, string>, logic: Record<string, string> = {}): Promise<RunningApp> {
  // Below the plugin, so the app finds the packages of the plugin.
  const folder = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
  const root = `services/${name}/`;
  const files = Object.fromEntries(store.list().filter((path) => path.startsWith(root)).map((path) => [path.slice(root.length), store.read(path)!]));
  for (const [path, content] of Object.entries({ ...files, ...logic })) {
    if (files[path] === undefined) throw new Error(`the app has no file ${path}`);
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }

  const port = await findFreePort();
  const app = Bun.spawn([process.execPath, 'src/main.ts'], { cwd: folder, env: { PATH: process.env.PATH, PORT: String(port), ...env }, stdout: 'pipe', stderr: 'pipe' });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100 && app.exitCode === null && !(await fetch(`${base}/health`).then((answer) => answer.ok, () => false)); i++) await Bun.sleep(100);
  const stop = async (): Promise<void> => {
    app.kill();
    await app.exited;
    rmSync(folder, { recursive: true, force: true });
  };
  if (app.exitCode !== null) {
    const output = (await new Response(app.stdout).text()) + (await new Response(app.stderr).text());
    await stop();
    throw new Error(`${name} did not start: ${output}`);
  }
  return { base, folder, stop };
}
