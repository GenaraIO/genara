import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import path from 'node:path';
import { CliError } from './errors';

export type TemporaryServer = { url: string; token: string; stop: () => void };

// Where this program lives, for the node_modules walk: its real file, and the global bin link resolved one step
// (`{prefix}/bin/genara` -> `{prefix}/lib/node_modules/@genara-io/cli/dist/cli.js`). Node runs the real path, and an
// `npm i -g <folder>` is a symlink into that folder, so the real path alone would miss the global node_modules.
export function listProgramPaths(entry = process.argv[1], own = fileURLToPath(import.meta.url)): string[] {
  if (!entry) return [own];
  try {
    return [own, path.resolve(path.dirname(entry), readlinkSync(entry))];
  } catch {
    return [own, path.resolve(entry)];
  }
}

// The npm package @genara-io/studio, when it is installed beside this program: the node_modules walk, not require.resolve,
// which stops at an "exports" map without ./package.json.
export function findStudioPackage(paths = listProgramPaths()): string | null {
  for (const start of paths) {
    for (let dir = path.dirname(start); ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, 'node_modules', '@genara-io', 'studio');
      if (existsSync(path.join(candidate, 'package.json'))) return candidate;
      if (path.dirname(dir) === dir) break;
    }
  }
  return null;
}

/** The web app: GENARA_APP_DIR, beside the compiled program, or the studio package; null when running from a checkout. */
export function findBuiltServer(execPath = process.execPath): string | null {
  const dirs = [process.env.GENARA_APP_DIR, path.join(path.dirname(execPath), 'app'), findStudioPackage()];
  const built = dirs.filter((dir): dir is string => Boolean(dir)).map((dir) => path.join(dir, 'server.js'));
  return built.find((file) => existsSync(file)) ?? null;
}

/** The node that runs this program, or `node` on the PATH when bun or the compiled program runs it. */
export const findNodeBinary = (): string => (process.versions.bun ? 'node' : process.execPath);

/** What to start for a server.js: the studio package's bin when it ships one (it links the build's externals first). */
export function findServerEntry(server: string): string {
  const bin = path.join(path.dirname(server), 'bin', 'genara-studio.js');
  return existsSync(bin) ? bin : server;
}

/** A TCP port the system hands out right now; another process could grab it before use. */
export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => (address && typeof address !== 'string' ? resolve(address.port) : reject(new Error('no free port'))));
    });
  });
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts the shipped web app under node on a free loopback port, for work that needs node's
 * module resolution (the compiled program cannot resolve packages for plugin code on disk).
 * Only a caller that knows the returned token may use its CLI routes.
 */
export async function startTemporaryServer(server: string, timeoutMs = 30_000): Promise<TemporaryServer> {
  const port = await findFreePort();
  const token = randomBytes(24).toString('hex');
  const child = spawn(findNodeBinary(), [findServerEntry(server)], {
    cwd: path.dirname(server),
    stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(port), HOSTNAME: '127.0.0.1', GENARA_CLI_TOKEN: token, GENARA_APP_DIR: path.dirname(server) },
  });
  let errors = '';
  let exited = false;
  child.stderr.on('data', (chunk: Buffer) => {
    errors = `${errors}${chunk.toString()}`.slice(-2000);
  });
  child.once('error', (error) => {
    exited = true;
    errors = error.message;
  });
  child.once('exit', () => {
    exited = true;
  });
  const url = `http://127.0.0.1:${port}`;
  const stop = (): void => void child.kill();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited) throw new CliError('error', `the web app did not start: ${errors.trim() || 'it exited'}`, 'Check that `node` is installed and on the PATH.');
    try {
      await fetch(`${url}/robots.txt`);
      return { url, token, stop };
    } catch {
      await sleep(100);
    }
  }
  stop();
  throw new CliError('error', 'the web app did not start in time', 'Check that `node` is installed and on the PATH.');
}
