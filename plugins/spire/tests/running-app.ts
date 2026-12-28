import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';

export type RunningApp = { base: string; readLog(): Promise<string>; stop(): Promise<void> };

const run = (command: string[], cwd: string): void => {
  const result = Bun.spawnSync(command, { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(`${command.join(' ')}: ${result.stderr.toString()}`);
};

/** An authority as SPIRE is one, with openssl. Each program gets a folder with the files of the SPIFFE helper. */
export class Authority {
  readonly folder = mkdtempSync(join(import.meta.dir, '..', '.running-certs-'));

  constructor() {
    run(['openssl', 'req', '-x509', '-sha256', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve', '-nodes', '-days', '1', '-subj', '/O=SPIFFE', '-keyout', 'ca.key', '-out', 'ca.pem'], this.folder);
  }

  issue(folder: string, names: string[]): string {
    const target = join(this.folder, folder);
    mkdirSync(`${target}.new`, { recursive: true });
    mkdirSync(target, { recursive: true });
    const from = `${target}.new`;
    writeFileSync(join(from, 'names'), `subjectAltName=${names.join(',')}\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth,clientAuth\n`);
    run(['openssl', 'req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve', '-nodes', '-subj', '/O=SPIRE', '-keyout', 'privkey.pem', '-out', 'request.pem'], from);
    run(['openssl', 'x509', '-req', '-sha256', '-in', 'request.pem', '-CA', '../ca.pem', '-CAkey', '../ca.key', '-CAcreateserial', '-days', '1', '-extfile', 'names', '-out', 'fullchain.pem'], from);
    writeFileSync(join(from, 'bundle.pem'), Bun.spawnSync(['cat', join(this.folder, 'ca.pem')]).stdout);
    for (const file of ['privkey.pem', 'bundle.pem', 'fullchain.pem']) {
      const now = new Date();
      utimesSync(join(from, file), now, now);
      renameSync(join(from, file), join(target, file));
    }
    return target;
  }

  remove(): void {
    rmSync(this.folder, { recursive: true, force: true });
  }
}

export const findFreePort = (): Promise<number> =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** Writes a rendered app to a folder; `logic` replaces files of it. */
export function writeApp(store: MemoryStore, name: string, folder: string, logic: Record<string, string> = {}): void {
  const root = `services/${name}/`;
  const files = Object.fromEntries(store.list().filter((path) => path.startsWith(root)).map((path) => [path.slice(root.length), store.read(path)!]));
  for (const [path, content] of Object.entries({ ...files, ...logic })) {
    if (files[path] === undefined) throw new Error(`the app has no file ${path}`);
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
}

/** Starts a rendered app under Node, which runs it in production; `logic` replaces files of it. */
export async function startApp(store: MemoryStore, name: string, env: Record<string, string>, logic: Record<string, string>): Promise<RunningApp> {
  // Below the plugin, so the app finds the packages of the plugin.
  const folder = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
  writeApp(store, name, folder, logic);
  // One file per module, as `nest build` writes them: a bundle hides imports that go in a circle.
  const options = ['--outDir', 'dist', '--noEmitOnError', 'false', '--noCheck'];
  run([join(import.meta.dir, '..', '..', '..', 'node_modules', '.bin', 'tsc'), '-p', 'tsconfig.json', ...options], folder);

  const port = await findFreePort();
  const log = join(folder, 'log');
  const app = Bun.spawn(['node', 'dist/src/main.js'], { cwd: folder, env: { PATH: process.env.PATH, PORT: String(port), ...env }, stdout: Bun.file(log), stderr: Bun.file(log) });
  const read = () => Bun.file(log).text();
  for (let i = 0; i < 100 && app.exitCode === null && !(await read()).includes('successfully started'); i++) await Bun.sleep(100);
  const stop = async (): Promise<void> => {
    app.kill();
    await app.exited;
    rmSync(folder, { recursive: true, force: true });
  };
  if (app.exitCode !== null || !(await read()).includes('successfully started')) {
    const output = await read();
    await stop();
    throw new Error(`${name} did not start: ${output}`);
  }
  await Bun.sleep(100);
  return { base: `${env.SPIFFE_MTLS === 'off' ? 'http' : 'https'}://localhost:${port}`, readLog: read, stop };
}

export type Answer = { status: number; body: Record<string, unknown> };

/** Calls with the certificate in `folder`, without one when it is left out. Run by Node, for the same TLS as in the apps. */
export async function callApp(url: string, authority: Authority, options: { method?: string; folder?: string; token?: string } = {}): Promise<Answer & { serial: string }> {
  const script = `
const { readFileSync } = require('node:fs');
const { url, ca, folder, token, method } = JSON.parse(process.argv[1]);
const read = (file) => folder && readFileSync(folder + '/' + file);
const headers = token ? { authorization: 'Bearer ' + token } : {};
const { request } = require(url.startsWith('https') ? 'node:https' : 'node:http');
const call = request(url, { method, headers, agent: false, ca: readFileSync(ca), cert: read('fullchain.pem'), key: read('privkey.pem') }, (answer) => {
  const serial = answer.socket.getPeerCertificate?.().serialNumber ?? '';
  let text = '';
  answer.on('data', (chunk) => (text += chunk)).on('end', () => console.log(JSON.stringify({ status: answer.statusCode, serial, body: text === '' ? {} : JSON.parse(text) })));
});
call.on('error', (error) => { console.error(error.message); process.exit(1); });
call.end();`;
  const input = JSON.stringify({ url, ca: join(authority.folder, 'ca.pem'), method: options.method ?? 'GET', folder: options.folder, token: options.token });
  const child = Bun.spawn(['node', '-e', script, input], { stdout: 'pipe', stderr: 'pipe' });
  const [output, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  if ((await child.exited) !== 0) throw new Error(error.trim());
  return JSON.parse(output) as Answer & { serial: string };
}
