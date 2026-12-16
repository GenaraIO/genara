import type { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { afterEach, expect, test } from 'bun:test';
import { openBrowser, startLoopbackServer, type LoopbackServer } from '../../lib/cli/browser-login';

const servers: LoopbackServer[] = [];

const fresh = async (): Promise<LoopbackServer> => {
  const server = await startLoopbackServer();
  servers.push(server);
  return server;
};

afterEach(() => {
  for (const server of servers.splice(0)) {
    // Every server rejects `received` on stop; nothing here awaits it after the fact.
    server.received.catch(() => {});
    server.stop();
  }
});

const post = (server: LoopbackServer, body: Record<string, string>): Promise<Response> => {
  const form = new URLSearchParams(body);
  return fetch(`http://127.0.0.1:${server.port}/cb`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
};

test('binds an ephemeral, unprivileged port and mints a state', async () => {
  const server = await fresh();
  expect(server.port).toBeGreaterThan(1023);
  expect(server.state.length).toBeGreaterThan(20);
});

// RFC 7636 §4.1: 43-128 chars, and the challenge is the verifier's own SHA-256, not a copy of it.
test('mints a code verifier/challenge pair per RFC 7636', async () => {
  const server = await fresh();
  expect(server.codeVerifier.length).toBeGreaterThanOrEqual(43);
  expect(server.codeVerifier).not.toBe(server.codeChallenge);
});

test('hands over the code that carries the matching state', async () => {
  const server = await fresh();
  const response = await post(server, { state: server.state, code: 'code-1' });

  expect(response.status).toBe(200);
  expect(await server.received).toEqual({ code: 'code-1' });
});

// Any page the user happens to visit can post here; only our own state gets through.
test('refuses a post with a foreign state and stays waiting', async () => {
  const server = await fresh();
  const response = await post(server, { state: 'not-ours', code: 'code-1' });

  expect(await response.text()).toContain('Rejected');
  const settled = await Promise.race([server.received.then(() => 'settled'), Promise.resolve('open')]);
  expect(settled).toBe('open');
});

test('refuses a post that carries no code', async () => {
  const server = await fresh();
  const response = await post(server, { state: server.state, code: '' });
  expect(await response.text()).toContain('Rejected');
});

test('answers a plain GET without handing anything over', async () => {
  const server = await fresh();
  const response = await fetch(`http://127.0.0.1:${server.port}/cb`);
  expect(await response.text()).toContain('Nothing to do here');
});

test('stopping a pending sign-in rejects rather than hanging forever', async () => {
  const server = await startLoopbackServer();
  const pending = server.received;
  server.stop();
  await expect(pending).rejects.toThrow('cancelled');
});

test('reads the form as multipart too', async () => {
  const server = await fresh();
  const form = new FormData();
  form.set('state', server.state);
  form.set('code', 'code-2');

  const response = await fetch(`http://127.0.0.1:${server.port}/cb`, { method: 'POST', body: form });

  expect(response.status).toBe(200);
  expect(await server.received).toEqual({ code: 'code-2' });
});

test('answers a post that is not a form without handing anything over', async () => {
  const server = await fresh();
  const response = await fetch(`http://127.0.0.1:${server.port}/cb`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });

  expect(await response.text()).toContain('Rejected');
});

test('labels the machine by its hostname', async () => {
  const { machineLabel } = await import('../../lib/cli/browser-login');
  const { hostname } = await import('node:os');
  expect(machineLabel()).toBe(hostname());
});

// Records the opener call instead of starting one.
const captureSpawn = (): { calls: [string, string[]][]; run: typeof spawn } => {
  const calls: [string, string[]][] = [];
  const run = ((command: string, args: string[]) => {
    calls.push([command, args]);
    return { on: () => undefined, unref: () => undefined };
  }) as unknown as typeof spawn;
  return { calls, run };
};

test('hands the url to the opener this platform uses', () => {
  const { calls, run } = captureSpawn();

  openBrowser('https://app.genara.io/cli-login?state=a', run);

  expect(calls).toHaveLength(1);
  expect(calls[0]![0]).toBe(platform() === 'win32' ? 'cmd' : platform() === 'darwin' ? 'open' : 'xdg-open');
});

test.skipIf(platform() === 'win32')('passes the url through unchanged elsewhere', () => {
  const { calls, run } = captureSpawn();
  const url = 'https://app.genara.io/cli-login?state=a&code=b';

  openBrowser(url, run);

  expect(calls[0]![1].at(-1)).toBe(url);
});

// A machine with no opener at all must not take the login down with it.
test('swallows a failure to spawn', () => {
  const run = (() => {
    throw new Error('spawn xdg-open ENOENT');
  }) as unknown as typeof spawn;

  expect(() => openBrowser('https://app.genara.io', run)).not.toThrow();
});
