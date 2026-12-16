import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import {
  authRoot,
  codegenRoot,
  exchangeCliLoginCode,
  fetchCatalogVersions,
  fetchSync,
  login,
  pluginRoot,
  projectRoot,
  publishArtifact,
  streamChanges,
} from '../../lib/cli/api';
import type { Credentials } from '../../lib/cli/config';

// Behind the front door, every backend hangs under one origin at its own prefix. A local stack runs them on separate ports.
// Both the prefixes and the credential that goes with each call are the contract here.
// A PAT must NOT be sent as a cookie, and a session must not be sent as a bearer.
type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let answer: { status: number; body: string; headers?: Record<string, string> } = {
  status: 200,
  body: '{}',
};
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  answer = { status: 200, body: '{}' };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(answer.body, { status: answer.status, headers: answer.headers });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of [
    'GENARA_AUTH_URL',
    'GENARA_CODEGEN_URL',
    'GENARA_PROJECT_URL',
    'GENARA_PLUGIN_URL',
  ]) {
    delete process.env[key];
  }
});

const only = () => {
  expect(calls).toHaveLength(1);
  return calls[0]!;
};
const headers = () => only().init.headers as Record<string, string>;

const session: Credentials = { apiBase: 'https://app.genara.io', sessionId: 'sid-1' };
const pat: Credentials = { apiBase: 'https://app.genara.io', pat: 'genara_pat_x' };

describe('the service roots', () => {
  it.each([
    ['authRoot', authRoot, '/api/auth-service'],
    ['codegenRoot', codegenRoot, '/api/code-generator-service'],
    ['projectRoot', projectRoot, '/api/project-service'],
    ['pluginRoot', pluginRoot, '/api/plugin-service'],
  ])('%s hangs under the api base by default', (_name, fn, suffix) => {
    expect(fn('https://app.genara.io')).toBe(`https://app.genara.io${suffix}`);
  });

  // A local stack runs the services on their own ports, and a trailing slash there would
  // produce a double slash in every path.
  it.each([
    ['GENARA_AUTH_URL', authRoot],
    ['GENARA_CODEGEN_URL', codegenRoot],
    ['GENARA_PROJECT_URL', projectRoot],
    ['GENARA_PLUGIN_URL', pluginRoot],
  ])('%s overrides it and loses a trailing slash', (key, fn) => {
    process.env[key] = 'http://localhost:3006/';

    expect(fn('https://app.genara.io')).toBe('http://localhost:3006');
  });
});

describe('the credential that goes out', () => {
  // A PAT rides as a bearer straight through to token-service /authz -- the one documented
  // exception to "client authorization is discarded". Everything else is a session cookie.
  it('sends a PAT as a bearer and never as a cookie', async () => {
    await fetchSync(pat, 'p-1');

    expect(headers().authorization).toBe('Bearer genara_pat_x');
    expect(headers().cookie).toBeUndefined();
  });

  it('sends a session as the front-door cookie and never as a bearer', async () => {
    await fetchSync(session, 'p-1');

    expect(headers().cookie).toBe('__Host-sessionId=sid-1');
    expect(headers().authorization).toBeUndefined();
  });
});

describe('the calls', () => {
  it('logs in against auth-service and names the client', async () => {
    answer = { status: 200, body: '{"userId":"u-1","email":"a@b","sessionId":"s-1"}' };

    await expect(login('https://app.genara.io', 'a@b', 'pw')).resolves.toMatchObject({
      sessionId: 's-1',
    });
    expect(only().url).toBe('https://app.genara.io/api/auth-service/login');
    expect(JSON.parse(String(only().init.body))).toEqual({
      email: 'a@b',
      password: 'pw',
      userAgent: 'genara-cli',
    });
  });

  // The verifier is what makes the one-time code worthless to whoever else received the
  // loopback POST (RFC 7636). It has to travel with the exchange.
  it('exchanges the login code together with its verifier', async () => {
    answer = { status: 200, body: '{"userId":"u-1","email":"a@b","sessionId":"s-1"}' };

    await exchangeCliLoginCode('https://app.genara.io', 'code-1', 'verifier-1');

    expect(only().url).toBe('https://app.genara.io/api/auth-service/cli-login/token');
    expect(JSON.parse(String(only().init.body))).toEqual({
      code: 'code-1',
      codeVerifier: 'verifier-1',
    });
  });

  it('publishes an artifact with its manifest and bundle', async () => {
    answer = { status: 200, body: '{"artifactId":"a-1","version":"1.0.0"}' };

    await publishArtifact(session, { id: 'zod', version: '1.0.0' }, { formatVersion: 4 });

    expect(only().url).toBe('https://app.genara.io/api/plugin-service/publish');
    expect(JSON.parse(String(only().init.body))).toMatchObject({
      version: '1.0.0',
      manifest: { id: 'zod' },
    });
  });

  it('posts the previous spec and the service filter to the sync route, each only when there is one', async () => {
    const previousSpec = { project: {} };
    await fetchSync(session, 'p/1', previousSpec, ['s-1']);
    expect(only().url).toBe('https://app.genara.io/api/code-generator-service/p%2F1/sync');
    expect(only().init.method).toBe('POST');
    expect(JSON.parse(String(only().init.body))).toEqual({ previousSpec, serviceIds: ['s-1'] });

    calls = [];
    await fetchSync(session, 'p-1', undefined, []);
    expect(JSON.parse(String(only().init.body))).toEqual({});
  });

  it('hands back the spec and the change set', async () => {
    answer = { status: 200, body: '{"spec":{"v":2},"changeSet":{"ops":[]}}' };

    await expect(fetchSync(session, 'p-1')).resolves.toEqual({ spec: { v: 2 }, changeSet: { ops: [] } });
  });
});

describe('the change stream', () => {
  const stream = (chunks: string[]) => {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    }) as typeof fetch;
  };

  it('listens on project-service with the credential of the caller and asks for an event stream', async () => {
    stream([]);

    await streamChanges(pat, 'p/1', () => undefined);

    expect(only().url).toBe('https://app.genara.io/api/project-service/p%2F1/changes/stream');
    expect(headers().authorization).toBe('Bearer genara_pat_x');
    expect(headers().accept).toBe('text/event-stream');
  });

  it('ticks for every data event, however the chunks cut it, and not for heartbeats', async () => {
    stream([': open\n\n', 'id: 1\ndata: {"seq":1}', '\n\n: ping\n\nid: 2\ndata: {"seq":2}\n\n']);
    let ticks = 0;

    await streamChanges(session, 'p-1', () => {
      ticks += 1;
    });

    expect(ticks).toBe(2);
  });

  it('passes the abort signal on', async () => {
    stream([]);
    const controller = new AbortController();

    await streamChanges(session, 'p-1', () => undefined, controller.signal);

    expect(only().init.signal).toBe(controller.signal);
  });

  it('fails with the status when the server refuses', async () => {
    answer = { status: 403, body: 'ERR_UNAUTHORIZED_PROJECT_ACCESS' };

    await expect(streamChanges(session, 'p-1', () => undefined)).rejects.toThrow('change stream failed (403)');
  });
});

describe('failures', () => {
  // The status and a slice of the body: enough to act on, capped so an HTML error page cannot
  // fill the terminal.
  it('names the step, the status and a capped body', async () => {
    answer = { status: 401, body: 'x'.repeat(500) };

    await expect(login('https://app.genara.io', 'a@b', 'pw')).rejects.toThrow(
      /login failed \(401\): x{300}$/,
    );
  });

  it.each([
    ['sync', () => fetchSync(session, 'p-1')],
    ['CLI login code exchange', () => exchangeCliLoginCode('https://app.genara.io', 'c', 'v')],
  ])('reports a failed %s', async (what, call) => {
    answer = { status: 500, body: 'boom' };

    await expect(call()).rejects.toThrow(`${what} failed (500): boom`);
  });

  // A 403 from the guard carries the code in the body and the scope it wanted in the header;
  // printing the body alone read as "Access denied" and named nothing.
  it('carries the scope the guard asked for into the message', async () => {
    answer = {
      status: 403,
      body: '{"code":"ERR_FORBIDDEN"}',
      headers: {
        'www-authenticate': 'Bearer error="insufficient_scope", scope="plugin-service:read"',
      },
    };

    await expect(fetchCatalogVersions(session)).rejects.toThrow('plugin-service:read');
  });

  it('names the artifact that failed to publish', async () => {
    answer = { status: 409, body: 'exists' };

    await expect(
      publishArtifact(session, { id: 'zod', version: '1.0.0' }, {}),
    ).rejects.toThrow('publish zod@1.0.0 failed (409)');
  });
});
