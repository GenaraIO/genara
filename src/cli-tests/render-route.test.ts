import { afterEach, expect, test } from 'bun:test';
import { findBuiltServer, findFreePort, findServerEntry, findStudioPackage, listProgramPaths } from '../../lib/cli/server-process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { POST } from '../app/api/cli-service/render-project/route';
import { POST as postInit } from '../app/api/cli-service/init-project/route';

const env = { ...process.env };

afterEach(() => {
  process.env = { ...env };
});

const post = (headers: Record<string, string>) =>
  POST(new Request('http://127.0.0.1:3999/api/cli-service/render-project', { method: 'POST', headers: { host: '127.0.0.1:3999', ...headers }, body: JSON.stringify({ project: 'x' }) }));

test('refuses a call without the token the command line started the server with', async () => {
  process.env.GENARA_CLI_TOKEN = 'secret';

  expect((await post({})).status).toBe(403);
  expect((await post({ 'x-genara-cli-token': 'wrong' })).status).toBe(403);
});

test('refuses every call when the server was not started by the command line', async () => {
  delete process.env.GENARA_CLI_TOKEN;

  expect((await post({ 'x-genara-cli-token': '' })).status).toBe(403);
});

test('refuses a call that names another host, even with the token', async () => {
  process.env.GENARA_CLI_TOKEN = 'secret';

  const response = await post({ host: 'evil.example', 'x-genara-cli-token': 'secret' });

  expect(response.status).toBeGreaterThanOrEqual(400);
});

test('init-project refuses the same calls as render-project', async () => {
  process.env.GENARA_CLI_TOKEN = 'secret';
  const call = (headers: Record<string, string>) =>
    postInit(new Request('http://127.0.0.1:3999/api/cli-service/init-project', { method: 'POST', headers: { host: '127.0.0.1:3999', ...headers }, body: JSON.stringify({ name: 'x' }) }));

  expect((await call({})).status).toBe(403);
  expect((await call({ 'x-genara-cli-token': 'wrong' })).status).toBe(403);
  expect((await call({ host: 'evil.example', 'x-genara-cli-token': 'secret' })).status).toBeGreaterThanOrEqual(400);
});

test('finds the shipped web app only beside the compiled program, in GENARA_APP_DIR or the studio package', () => {
  delete process.env.GENARA_APP_DIR;
  expect(findBuiltServer('/nonexistent/dir/genara-oss')).toBeNull();
  process.env.GENARA_APP_DIR = '/nonexistent/studio';
  expect(findBuiltServer('/nonexistent/dir/genara-oss')).toBeNull();
});

test('starts the studio bin when the package ships one, else server.js itself', () => {
  expect(findServerEntry('/nonexistent/studio/server.js')).toBe('/nonexistent/studio/server.js');
});

test('hands out a free loopback port', async () => {
  expect(await findFreePort()).toBeGreaterThan(1023);
});

// `npm i -g <folder>` links the program into the global node_modules; the studio beside it is found through the bin link.
test('finds the studio package through the global bin link, not only the real program path', () => {
  const prefix = mkdtempSync(path.join(tmpdir(), 'genara-prefix-'));
  try {
    const cli = path.join(prefix, 'lib/node_modules/@genara-io/cli/dist');
    const studio = path.join(prefix, 'lib/node_modules/@genara-io/studio');
    mkdirSync(cli, { recursive: true });
    mkdirSync(path.join(prefix, 'bin'), { recursive: true });
    mkdirSync(studio, { recursive: true });
    writeFileSync(path.join(cli, 'cli.js'), '');
    writeFileSync(path.join(studio, 'package.json'), '{}');
    writeFileSync(path.join(studio, 'server.js'), '');
    symlinkSync('../lib/node_modules/@genara-io/cli/dist/cli.js', path.join(prefix, 'bin/genara'));

    const paths = listProgramPaths(path.join(prefix, 'bin/genara'), '/elsewhere/checkout/dist/cli.js');
    expect(paths).toEqual(['/elsewhere/checkout/dist/cli.js', path.join(cli, 'cli.js')]);
    expect(findStudioPackage(paths)).toBe(studio);
    expect(findStudioPackage(['/elsewhere/checkout/dist/cli.js'])).toBeNull();
    // A plain file (no link) counts as it is; no entry at all leaves only the program's own path.
    expect(listProgramPaths(path.join(cli, 'cli.js'), '/own.js')).toEqual(['/own.js', path.join(cli, 'cli.js')]);
    expect(listProgramPaths('', '/own.js')).toEqual(['/own.js']);
  } finally {
    rmSync(prefix, { recursive: true, force: true });
  }
});
