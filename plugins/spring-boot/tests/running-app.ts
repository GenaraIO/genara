import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import manifest from '../plugin.json';

// The build image of the plugin itself; without Docker, or before the image was pulled, the tests of a running app skip.
const IMAGE = manifest.contributes.runtime.toolchain.image;

/** For the hook that stops the apps: when its time is up Bun ends the Docker command, and the container would run on. */
export const CLEANUP_MS = 60_000;
/** For an app no hook stops, since its test run was ended: it stops by itself. */
const LIFETIME = ['timeout', '20m'];
const docker = Bun.which('docker');
export const hasImage = docker !== null && Bun.spawnSync([docker, 'image', 'inspect', IMAGE]).exitCode === 0;

type Env = Record<string, string | undefined>;

/** A running service: its address, its container and its folder. */
export type App = { base: string; container: string; folder: string };

const runDocker = (...args: string[]): { code: number; text: string } => {
  const result = Bun.spawnSync([docker!, ...args]);
  return { code: result.exitCode, text: `${result.stdout.toString()}${result.stderr.toString()}`.trim() };
};

const buildMounts = (folder: string): string[] => ['--add-host', 'host.docker.internal:host-gateway', '-v', `${folder}:/src`, '-v', 'genara-spring-boot-test-m2:/root/.m2', '-w', '/src'];
const buildVariables = (env: Env): string[] => Object.entries(env).flatMap(([key, value]) => (value === undefined ? [] : ['-e', `${key}=${value}`]));

/** Builds the service below `root` with its own Maven build and starts it; `change` may put code of the test into a file. */
export async function startApp(store: MemoryStore, root: string, env: Env, change = (_path: string, source: string): string => source, added: Record<string, string> = {}): Promise<App> {
  const folder = mkdtempSync(join(tmpdir(), 'spring-app-'));
  const rendered = store.list().filter((path) => path.startsWith(`${root}/`)).map((path) => [path.slice(root.length + 1), change(path, store.read(path)!)]);
  for (const [path, source] of [...rendered, ...Object.entries(added)] as [string, string][]) {
    const target = join(folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
  }
  const build = Bun.spawn([docker!, 'run', '--rm', ...buildMounts(folder), IMAGE, 'mvn', '-B', '-ntp', '-q', 'package'], { stdout: 'pipe', stderr: 'pipe' });
  if ((await build.exited) !== 0) throw new Error(await new Response(build.stdout).text());
  const started = runDocker('run', '-d', '-p', '127.0.0.1::8080', ...buildVariables(env), ...buildMounts(folder), IMAGE, ...LIFETIME, 'java', '-jar', 'target/app.jar');
  if (started.code !== 0) throw new Error(started.text);
  const container = started.text;
  const base = `http://${runDocker('port', container, '8080').text}`;
  // Any answer will do: it comes from the service.
  for (let i = 0; i < 300 && !(await fetch(`${base}/none`).then(() => true, () => false)); i++) {
    if (runDocker('inspect', '-f', '{{.State.Running}}', container).text !== 'true') {
      const { text } = runDocker('logs', container);
      stopApp({ base, container, folder });
      throw new Error(text);
    }
    await Bun.sleep(200);
  }
  return { base, container, folder };
}

/** Starts a built service once more and waits for its end, for one that must not start. */
export const runApp = (folder: string, env: Env): { code: number; text: string } =>
  runDocker('run', '--rm', ...buildVariables(env), ...buildMounts(folder), IMAGE, 'java', '-jar', 'target/app.jar');

export const readLog = (app: App): string => runDocker('logs', app.container).text;

export function stopApp(app: App | undefined): void {
  if (app === undefined) return;
  runDocker('rm', '-f', app.container);
  rmSync(app.folder, { recursive: true, force: true });
}
