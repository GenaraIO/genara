import { createInterface } from 'node:readline/promises';
import { DEFAULT_API_BASE, authRoot, exchangeCliLoginCode, login, pluginRoot } from '../../../packages/cli-kit/src/platform';
import { machineLabel, openBrowser, startLoopbackServer } from './browser-login';
import { deleteCredentials, writeCredentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { assertTerminal } from '../../../packages/cli-kit/src/prompt';

const PAT_PREFIX = 'genara_pat_';

/** The origin a login really went to: GENARA_AUTH_URL or GENARA_PLUGIN_URL win over the platform address. */
export const readLoginOrigin = (root: string): string => (URL.canParse(root) ? new URL(root).origin : root);

const NO_TERMINAL_HINT = 'Set GENARA_PAT (or `login --pat <token>`), or GENARA_EMAIL and GENARA_PASSWORD with `--password`.';

const ask = async (question: string): Promise<string> => {
  assertTerminal(NO_TERMINAL_HINT);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
};

/** Reads without echoing; stops with a usage error where there is no terminal. */
function askSecret(question: string): Promise<string> {
  assertTerminal(NO_TERMINAL_HINT);

  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = '';

    const onData = (chunk: Buffer): void => {
      for (const byte of chunk) {
        if (byte === 3) {
          cleanup();
          reject(new Error('aborted'));
          return;
        }
        if (byte === 13 || byte === 10) {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (byte === 127 || byte === 8) value = value.slice(0, -1);
        else value += String.fromCharCode(byte);
      }
    };

    const cleanup = (): void => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', onData);
    };

    process.stdin.on('data', onData);
  });
}

/** `pat` is a token, or true to read it from GENARA_PAT or a prompt. */
export type LoginOptions = { pat?: boolean | string; password?: boolean; logout?: boolean };

export type LoginResult = { loggedIn: boolean; method: 'browser' | 'pat' | 'password' | 'logout'; apiBase?: string; email?: string };

/** `openBrowser` is replaceable for tests. */
export type LoginDeps = { openBrowser?: (url: string) => void };

export async function loginCommand(apiBase = DEFAULT_API_BASE, options: LoginOptions = {}, deps: LoginDeps = {}): Promise<LoginResult> {
  if (options.logout) return logout();
  if (options.pat) return patLogin(apiBase, typeof options.pat === 'string' ? options.pat : undefined);
  if (options.password) return passwordLogin(apiBase);
  return browserLogin(apiBase, deps.openBrowser ?? openBrowser);
}

function logout(): LoginResult {
  console.log(deleteCredentials() ? 'logged out' : 'no stored login to remove');
  if (process.env.GENARA_PAT) console.log('GENARA_PAT is still set in this environment and keeps working until you unset it');
  return { loggedIn: false, method: 'logout' };
}

/**
 * The browser holds the session; this opens a loopback listener and lets the page POST it back.
 * A form post, not fetch(): since Chrome 142 a fetch from a public origin to a loopback address
 * needs the Local Network Access permission, while a form submission is a navigation and does not.
 */
async function browserLogin(apiBase: string, open: (url: string) => void): Promise<LoginResult> {
  assertTerminal(NO_TERMINAL_HINT);
  const server = await startLoopbackServer();
  const url =
    `${apiBase}/cli-login?redirect_uri=${encodeURIComponent(`http://127.0.0.1:${server.port}/cb`)}` +
    `&state=${encodeURIComponent(server.state)}&name=${encodeURIComponent(machineLabel())}` +
    `&code_challenge=${encodeURIComponent(server.codeChallenge)}`;

  console.log(`opening ${url}`);
  console.log('waiting for the browser — ctrl-c to cancel');
  open(url);

  try {
    const { code } = await server.received;
    const session = await exchangeCliLoginCode(apiBase, code, server.codeVerifier);
    writeCredentials({
      apiBase,
      sessionId: session.sessionId,
      userId: session.userId,
      email: session.email,
    });
    console.log(`logged in as ${session.email} against ${readLoginOrigin(authRoot(apiBase))}`);
    return { loggedIn: true, method: 'browser', apiBase, email: session.email };
  } finally {
    server.stop();
  }
}

/**
 * No exchange step exists for a PAT (auth seam, Genara digital twin): it IS the credential,
 * verified fresh by token-service on every request, so there is nothing to redeem up front.
 * This call only proves it works before writing it down, the same reason the other two modes
 * print who they logged in as.
 */
async function patLogin(apiBase: string, token?: string): Promise<LoginResult> {
  const pat = (token ?? process.env.GENARA_PAT ?? (await askSecret('personal access token: '))).trim();
  if (!pat.startsWith(PAT_PREFIX)) {
    throw new CliError('usage', `not a personal access token (expected the ${PAT_PREFIX} prefix)`, 'Create one in the platform settings and pass it with `--pat <token>`.');
  }

  const response = await fetch(`${pluginRoot(apiBase)}/catalog`, {
    headers: { authorization: `Bearer ${pat}` },
  });
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 300);
    throw new CliError(response.status === 401 || response.status === 403 ? 'not_logged_in' : 'http_error', `personal access token rejected (${response.status}): ${body}`, 'Check the token and its scopes.');
  }

  writeCredentials({ apiBase, pat });
  console.log(`logged in via personal access token against ${readLoginOrigin(pluginRoot(apiBase))}`);
  return { loggedIn: true, method: 'pat', apiBase };
}

/** The password never leaves this process, and only the session id is written to disk. */
async function passwordLogin(apiBase: string): Promise<LoginResult> {
  const email = process.env.GENARA_EMAIL ?? (await ask('email: '));
  const password = process.env.GENARA_PASSWORD ?? (await askSecret('password: '));

  const session = await login(apiBase, email, password);
  writeCredentials({
    apiBase,
    sessionId: session.sessionId,
    userId: session.userId,
    email: session.email,
  });
  console.log(`logged in as ${session.email} against ${readLoginOrigin(authRoot(apiBase))}`);
  return { loggedIn: true, method: 'password', apiBase, email: session.email };
}
