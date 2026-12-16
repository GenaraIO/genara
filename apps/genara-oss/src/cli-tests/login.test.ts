import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loginCommand } from '../../lib/cli/commands/login';

const session = { sessionId: 's-1', userId: 'u-1', email: 'a@b.c' };
let catalogStatus = 200;
const requests: { path: string; auth: string | null }[] = [];
const fake = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    requests.push({ path: pathname, auth: request.headers.get('authorization') });
    if (pathname === '/api/plugin-service/catalog') return new Response('[]', { status: catalogStatus });
    return Response.json(session);
  },
});
const base = `http://127.0.0.1:${fake.port}`;

const env = { ...process.env };
const stdin = process.stdin as unknown as Record<string, unknown>;
const stdout = process.stdout as unknown as Record<string, unknown>;
const real = { stdin: { isTTY: stdin.isTTY, setRawMode: stdin.setRawMode, resume: stdin.resume, pause: stdin.pause }, stdoutTty: stdout.isTTY };
let home = '';
const readStored = (): Record<string, unknown> => JSON.parse(readFileSync(path.join(home, 'credentials.json'), 'utf8'));

const setTerminal = (on: boolean): void => {
  stdin.isTTY = on;
  stdout.isTTY = on;
};

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'genara-login-'));
  process.env.GENARA_CREDENTIALS_FILE = path.join(home, 'credentials.json');
  delete process.env.GENARA_PAT;
  delete process.env.GENARA_EMAIL;
  delete process.env.GENARA_PASSWORD;
  catalogStatus = 200;
  requests.length = 0;
  spyOn(console, 'log').mockImplementation(() => {});
  setTerminal(false);
});

afterEach(() => {
  process.env = { ...env };
  Object.assign(stdin, real.stdin);
  stdout.isTTY = real.stdoutTty;
  rmSync(home, { recursive: true, force: true });
});

afterAll(() => {
  fake.stop(true);
});

// Raw-mode stdin, fed byte by byte the way a terminal delivers keystrokes.
const typeIntoTty = (keys: string): void => {
  setTerminal(true);
  stdin.setRawMode = () => {};
  stdin.resume = () => {};
  stdin.pause = () => {};
  queueMicrotask(() => process.stdin.emit('data', Buffer.from(keys, 'latin1')));
};

// What the web page does after sign-in: post state and code to the loopback address.
const answerFromBrowser = (url: string): void => {
  const query = new URL(url).searchParams;
  void fetch(query.get('redirect_uri')!, { method: 'POST', body: new URLSearchParams({ state: query.get('state')!, code: 'code-1' }) });
};

test('logs in through the browser and stores the session', async () => {
  setTerminal(true);
  const opened: string[] = [];

  const result = await loginCommand(base, {}, { openBrowser: (url) => { opened.push(url); answerFromBrowser(url); } });

  expect(opened[0]).toContain(`${base}/cli-login?redirect_uri=`);
  expect(opened[0]).toContain('code_challenge=');
  expect(result).toEqual({ loggedIn: true, method: 'browser', apiBase: base, email: 'a@b.c' });
  expect(readStored()).toEqual({ apiBase: base, ...session });
  expect(requests.map((request) => request.path)).toEqual(['/api/auth-service/cli-login/token']);
});

test('the browser login refuses to wait without a terminal', async () => {
  const opened: string[] = [];

  await expect(loginCommand(base, {}, { openBrowser: (url) => void opened.push(url) })).rejects.toMatchObject({ code: 'no_terminal', exit: 2 });
  expect(opened).toEqual([]);
});

test('stores a personal access token from the environment only after it worked once', async () => {
  process.env.GENARA_PAT = 'genara_pat_abc';

  const result = await loginCommand(base, { pat: true });

  expect(result).toEqual({ loggedIn: true, method: 'pat', apiBase: base });
  expect(readStored()).toEqual({ apiBase: base, pat: 'genara_pat_abc' });
  expect(requests[0]).toEqual({ path: '/api/plugin-service/catalog', auth: 'Bearer genara_pat_abc' });
});

test('takes the token from the option, ahead of the environment', async () => {
  process.env.GENARA_PAT = 'genara_pat_env';

  await loginCommand(base, { pat: 'genara_pat_arg' });

  expect(readStored().pat).toBe('genara_pat_arg');
});

test('refuses a token without the PAT prefix as a usage error', async () => {
  await expect(loginCommand(base, { pat: 'not-a-pat' })).rejects.toMatchObject({ code: 'usage', exit: 2 });
  expect(existsSync(path.join(home, 'credentials.json'))).toBe(false);
});

test('names the status when the token is rejected and stores nothing', async () => {
  catalogStatus = 401;

  await expect(loginCommand(base, { pat: 'genara_pat_abc' })).rejects.toMatchObject({ code: 'not_logged_in', exit: 3 });
  expect(existsSync(path.join(home, 'credentials.json'))).toBe(false);
});

test('a server error on the token check is a plain http error', async () => {
  catalogStatus = 500;

  await expect(loginCommand(base, { pat: 'genara_pat_abc' })).rejects.toMatchObject({ code: 'http_error', exit: 1 });
});

test('reads a token from a terminal without echo, honouring backspace', async () => {
  typeIntoTty('genara_pat_abX\x7fc\r');

  await loginCommand(base, { pat: true });

  expect(readStored().pat).toBe('genara_pat_abc');
});

test('ctrl-c at the hidden prompt aborts the login', async () => {
  typeIntoTty('genara\x03');
  await expect(loginCommand(base, { pat: true })).rejects.toThrow('aborted');
});

test('asking for a token without a terminal is a usage error, not a wait', async () => {
  await expect(loginCommand(base, { pat: true })).rejects.toMatchObject({ code: 'no_terminal', exit: 2 });
});

test('password login takes the credentials from the environment', async () => {
  process.env.GENARA_EMAIL = 'a@b.c';
  process.env.GENARA_PASSWORD = 'pw';

  const result = await loginCommand(base, { password: true });

  expect(result.method).toBe('password');
  expect(readStored()).toEqual({ apiBase: base, ...session });
});

test('password login without a terminal and without the environment never asks', async () => {
  await expect(loginCommand(base, { password: true })).rejects.toMatchObject({ code: 'no_terminal' });
});

test('logout removes the stored login and says so', async () => {
  process.env.GENARA_PAT = 'genara_pat_abc';
  await loginCommand(base, { pat: true });
  delete process.env.GENARA_PAT;

  expect(await loginCommand(undefined, { logout: true })).toEqual({ loggedIn: false, method: 'logout' });
  expect(existsSync(path.join(home, 'credentials.json'))).toBe(false);
  expect(await loginCommand(undefined, { logout: true })).toEqual({ loggedIn: false, method: 'logout' });
});

test('logout warns that GENARA_PAT keeps working', async () => {
  process.env.GENARA_PAT = 'genara_pat_abc';
  const log = spyOn(console, 'log');

  await loginCommand(undefined, { logout: true });

  expect(log.mock.calls.map((call) => String(call[0]))).toContain('GENARA_PAT is still set in this environment and keeps working until you unset it');
});

test('names the origin the login really went to, and keeps an unparsable address as it is', async () => {
  const { readLoginOrigin } = await import('../../lib/cli/commands/login');
  expect(readLoginOrigin('http://localhost:3001')).toBe('http://localhost:3001');
  expect(readLoginOrigin('https://app.genara.io/api/auth-service')).toBe('https://app.genara.io');
  expect(readLoginOrigin('not a url')).toBe('not a url');
});
