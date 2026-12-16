import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hostname, platform } from 'node:os';

export type LoopbackResult = { code: string };

export type LoopbackServer = {
  /** The ephemeral port the OS handed out; the page may only post here. */
  port: number;
  state: string;
  /** RFC 7636: only this process ever sees it — the challenge is what crosses the browser. */
  codeVerifier: string;
  codeChallenge: string;
  received: Promise<LoopbackResult>;
  stop(): void;
};

// RFC 7636 §4.1: 32 random bytes, base64url — 43 chars, exactly its minimum length.
function newCodeVerifier(): string {
  return randomBytes(32).toString('base64url');
}

// §4.2, S256 method: unpadded base64url of the verifier's SHA-256. Node's 'base64url' encoding
// omits padding already, so no extra stripping is needed.
function codeChallengeFor(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

const page = (title: string, body: string): string =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
  `<body style="font:16px system-ui;margin:4rem auto;max-width:32rem"><h1>${title}</h1><p>${body}</p>`;

const send = (response: ServerResponse, html: string): void => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  response.end(html);
};

const readBody = (request: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });

/**
 * Listens on 127.0.0.1 for the one form POST the browser page makes. The IP literal, not
 * "localhost" (RFC 8252 §7.3) — the name can resolve to another interface, and this socket must
 * never be reachable from one.
 */
export async function startLoopbackServer(): Promise<LoopbackServer> {
  const state = randomBytes(24).toString('base64url');
  const codeVerifier = newCodeVerifier();
  const codeChallenge = codeChallengeFor(codeVerifier);
  let settle: (result: LoopbackResult) => void;
  let fail: (error: Error) => void;

  const received = new Promise<LoopbackResult>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  const server = createServer((request, response) => {
    if (request.method !== 'POST') return send(response, page('Nothing to do here', 'This address only accepts the sign-in form post.'));
    readBody(request)
      .then(async (body) => {
        const form = await new Response(body.toString('utf8'), { headers: { 'content-type': request.headers['content-type'] ?? '' } }).formData();
        // Anything without the state this process just generated did not come from our own
        // request — a page the user happened to visit could post here too.
        if (form.get('state') !== state) return send(response, page('Rejected', 'That did not come from this machine’s sign-in attempt.'));
        const code = form.get('code');
        if (typeof code !== 'string' || code.length === 0) return send(response, page('Rejected', 'The answer carried no code.'));
        settle({ code });
        return send(response, page('Connected', 'You can close this tab and go back to the terminal.'));
      })
      .catch(() => send(response, page('Rejected', 'The answer could not be read.')));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  // Only a pipe or socket address is a string, and this one asked for a TCP port explicitly.
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('the loopback listener came up without a port');
  }

  return {
    port: (address as AddressInfo).port,
    state,
    codeVerifier,
    codeChallenge,
    received,
    stop() {
      server.close();
      server.closeAllConnections();
      fail(new Error('sign-in was cancelled'));
    },
  };
}

/** Best-effort; the caller prints the URL too, so a machine without a browser still gets through. */
export function openBrowser(url: string, run: typeof spawn = spawn): void {
  // cmd.exe parses '&' as a command separator even inside an argv element handed to it, so an
  // unescaped URL with multiple query params gets cut at the first '&'. Quoting the whole
  // argument instead conflicts with the runtime's own Windows arg-escaping (it backslash-escapes the
  // quotes we add, and 'start' then reads the leading backslash as a file path). '^&' is cmd's
  // own escape for a literal '&' and survives both layers untouched (verified end-to-end).
  const [command, args] =
    platform() === 'win32'
      ? ['cmd', ['/c', 'start', '', url.replace(/&/g, '^&')]]
      : platform() === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];

  try {
    const child = run(/*turbopackIgnore: true*/ command, args, { stdio: 'ignore', detached: true });
    // A missing opener (no xdg-open) arrives as an event, not as a throw.
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // ignored: the printed URL is the fallback
  }
}

export const machineLabel = (): string => hostname();
