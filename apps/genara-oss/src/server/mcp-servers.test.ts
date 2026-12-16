import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-mcp-servers-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;

const { prepareData } = await import('./data');
const { handleApiRequest } = await import('./api/router');
const { forwardMcpRequest } = await import('../../lib/mcp-servers');
const { getDb } = await import('../../lib/db');

const SECRET = 'Bearer mcp-secret-456';
const OTHER_SECRET = 'other-secret-789';

type Seen = { method: string; headers: Record<string, string>; body: string };
type Server = { id: string; name: string; url: string; enabled: boolean; headerNames: string[] };

let seen: Seen[] = [];
let releaseSecondEvent: () => void = () => undefined;
let secondEvent = new Promise<void>((resolve) => (releaseSecondEvent = resolve));

const upstream = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    seen.push({ method: request.method, headers: Object.fromEntries(request.headers.entries()), body: await request.text() });
    if (url.pathname === '/redirect') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:1/steal' } });
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method === 'GET') {
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode('event: message\ndata: {"n":1}\n\n'));
          await secondEvent;
          controller.enqueue(encoder.encode('event: message\ndata: {"n":2}\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'session-1' } });
    }
    return Response.json({ jsonrpc: '2.0', id: 1, result: {} }, { headers: { 'mcp-session-id': 'session-1', 'set-cookie': 'leak=1' } });
  },
});

const mcpUrl = `http://127.0.0.1:${upstream.port}/mcp`;
const api = (method: string, path = '', body: Record<string, unknown> = {}) =>
  handleApiRequest({ method, segments: ['mcp-servers', ...path.split('/').filter(Boolean)], query: new URLSearchParams(), body });
const bodyOf = <T>(response: { body?: unknown }): T => response.body as T;
const proxy = (id: string, init: RequestInit = {}) => forwardMcpRequest(new Request(`http://127.0.0.1/api/mcp-proxy/${id}`, init), id);

beforeAll(async () => {
  await prepareData(['genara-db']);
});
afterEach(() => {
  seen = [];
  secondEvent = new Promise<void>((resolve) => (releaseSecondEvent = resolve));
});
afterAll(async () => {
  await upstream.stop(true);
});

describe('mcp server routes', () => {
  it('runs the migration at startup, so both tables exist', async () => {
    const tables = await getDb().$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'mcp_server%' ORDER BY name");
    expect(tables.map((table) => table.name)).toEqual(['mcp_server', 'mcp_server_header']);
    const applied = await getDb().$queryRawUnsafe<{ name: string }[]>("SELECT name FROM _genara_migrations WHERE name LIKE '%_mcp_servers'");
    expect(applied).toHaveLength(1);
  });

  it('creates a server with headers and answers with their names only', async () => {
    const made = await api('POST', '', { name: 'Tools', url: mcpUrl, headers: [{ name: 'Authorization', value: SECRET }, { name: 'X-Team', value: OTHER_SECRET }] });
    expect(made.status).toBe(201);
    expect(JSON.stringify(made.body)).not.toContain(SECRET);
    expect(JSON.stringify(made.body)).not.toContain(OTHER_SECRET);
    expect(bodyOf<Server>(made)).toMatchObject({ name: 'Tools', url: mcpUrl, enabled: true, headerNames: ['authorization', 'x-team'] });
    const list = await api('GET');
    expect(JSON.stringify(list.body)).not.toContain(SECRET);
    expect(bodyOf<Server[]>(list).map((server) => server.name)).toEqual(['Tools']);
    const one = await api('GET', bodyOf<Server>(made).id);
    expect(JSON.stringify(one.body)).not.toContain(SECRET);
    expect(bodyOf<Server>(one).headerNames).toEqual(['authorization', 'x-team']);
  });

  it('sets, replaces and removes headers by name, never echoing a value', async () => {
    const { id } = bodyOf<Server>(await api('POST', '', { name: 'Edit', url: mcpUrl }));
    const set = await api('PUT', `${id}/headers/X-Key`, { value: 'v1' });
    expect(set.status).toBe(200);
    expect(JSON.stringify(set.body)).not.toContain('v1');
    expect(bodyOf<Server>(set).headerNames).toEqual(['x-key']);
    await api('PUT', `${id}/headers/x-key`, { value: 'v2' });
    expect(await getDb().mcpServerHeader.findMany({ where: { server_id: id }, select: { name: true, value: true } })).toEqual([{ name: 'x-key', value: 'v2' }]);

    const patched = await api('PATCH', id, { setHeaders: [{ name: 'X-A', value: 'a' }], removeHeaders: ['x-key'], enabled: false, name: 'Edited' });
    expect(bodyOf<Server>(patched)).toMatchObject({ name: 'Edited', enabled: false, headerNames: ['x-a'] });
    expect(JSON.stringify(patched.body)).not.toContain('"a"');

    const replaced = await api('PATCH', id, { headers: [{ name: 'X-B', value: 'b' }, { name: 'x-b', value: 'b2' }] });
    expect(bodyOf<Server>(replaced).headerNames).toEqual(['x-b']);
    expect((await getDb().mcpServerHeader.findFirst({ where: { server_id: id } }))?.value).toBe('b2');

    const removed = await api('DELETE', `${id}/headers/X-B`);
    expect(bodyOf<Server>(removed).headerNames).toEqual([]);
  });

  it('refuses bad input: url, header names the proxy owns, line breaks', async () => {
    expect((await api('POST', '', { name: 'Bad', url: 'ftp://example.com' })).status).toBe(400);
    expect((await api('POST', '', { name: '', url: mcpUrl })).status).toBe(400);
    const reserved = await api('POST', '', { name: 'R', url: mcpUrl, headers: [{ name: 'Mcp-Session-Id', value: 'x' }] });
    expect(JSON.stringify(reserved.body)).toContain('ERR_MCP_HEADER_NAME_RESERVED');
    const broken = await api('POST', '', { name: 'B', url: mcpUrl, headers: [{ name: 'X-A', value: 'a\r\nHost: evil' }] });
    expect(JSON.stringify(broken.body)).toContain('ERR_MCP_HEADER_VALUE_INVALID');
    expect((await api('POST', '', { name: 'B', url: mcpUrl, headers: [{ name: 'bad name', value: 'a' }] })).status).toBe(400);
    expect((await api('POST', '', { name: 'B', url: mcpUrl, extra: true })).status).toBe(400);
    const { id } = bodyOf<Server>(await api('POST', '', { name: 'Ok', url: mcpUrl }));
    expect((await api('PUT', `${id}/headers/host`, { value: 'x' })).status).toBe(400);
    expect((await api('PUT', `${id}/headers/x-a`, {})).status).toBe(400);
    expect((await api('PATCH', id, { url: 'javascript:alert(1)' })).status).toBe(400);
  });

  it('answers 404 for an unknown id and 501 for other routes', async () => {
    expect((await api('GET', 'nope')).status).toBe(404);
    expect((await api('PATCH', 'nope', { name: 'x' })).status).toBe(404);
    expect((await api('DELETE', 'nope')).status).toBe(404);
    expect((await api('PUT', 'nope/headers/x-a', { value: 'v' })).status).toBe(404);
    expect((await api('DELETE', 'nope/headers/x-a')).status).toBe(404);
    expect((await api('PUT', '')).status).toBe(501);
    expect((await api('POST', 'nope')).status).toBe(501);
    expect((await api('GET', 'nope/headers/x-a')).status).toBe(501);
    expect((await api('GET', 'nope/other')).status).toBe(501);
    expect((await api('GET', 'nope/headers/x-a/more')).status).toBe(501);
  });

  it('deletes a server together with its headers', async () => {
    const { id } = bodyOf<Server>(await api('POST', '', { name: 'Gone', url: mcpUrl, headers: [{ name: 'X-A', value: 'a' }] }));
    expect((await api('DELETE', id)).status).toBe(204);
    expect(await getDb().mcpServerHeader.count({ where: { server_id: id } })).toBe(0);
    expect((await api('GET', id)).status).toBe(404);
  });
});

describe('mcp proxy', () => {
  const createServer = async (extra: Record<string, unknown> = {}) =>
    bodyOf<Server>(await api('POST', '', { name: 'Proxied', url: mcpUrl, headers: [{ name: 'Authorization', value: SECRET }], ...extra })).id;

  it('adds the stored headers and passes the session and protocol headers through', async () => {
    const id = await createServer();
    const response = await proxy(id, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-session-id': 'session-1', 'mcp-protocol-version': '2025-06-18' },
      body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('mcp-session-id')).toBe('session-1');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(seen[0]).toMatchObject({ method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' });
    expect(seen[0]!.headers).toMatchObject({ authorization: SECRET, 'mcp-session-id': 'session-1', 'mcp-protocol-version': '2025-06-18', 'content-type': 'application/json' });
  });

  it('lets the browser override no stored header and drops its other headers', async () => {
    const id = await createServer();
    await (await proxy(id, { method: 'POST', headers: { authorization: 'Bearer from-browser', cookie: 'session=abc', 'x-forwarded-for': '1.2.3.4' }, body: '{}' })).text();
    expect(seen[0]!.headers.authorization).toBe(SECRET);
    expect(seen[0]!.headers.cookie).toBeUndefined();
    expect(seen[0]!.headers['x-forwarded-for']).toBeUndefined();
  });

  it('streams the SSE answer of a GET as it arrives', async () => {
    const id = await createServer();
    const response = await proxy(id, { method: 'GET', headers: { accept: 'text/event-stream', 'mcp-session-id': 'session-1' } });
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('"n":1');
    releaseSecondEvent();
    let rest = '';
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) rest += new TextDecoder().decode(chunk.value);
    expect(rest).toContain('"n":2');
    expect(seen[0]!.headers.authorization).toBe(SECRET);
  });

  it('forwards DELETE to end the session', async () => {
    const id = await createServer();
    const response = await proxy(id, { method: 'DELETE', headers: { 'mcp-session-id': 'session-1' } });
    expect(response.status).toBe(204);
    expect(seen[0]).toMatchObject({ method: 'DELETE' });
    expect(seen[0]!.headers['mcp-session-id']).toBe('session-1');
  });

  it('refuses unknown and disabled servers and other methods without calling upstream', async () => {
    expect((await proxy('unknown', { method: 'POST', body: '{}' })).status).toBe(404);
    const disabled = await createServer({ enabled: false });
    const refused = await proxy(disabled, { method: 'POST', body: '{}' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'ERR_MCP_SERVER_DISABLED' });
    expect((await proxy(disabled, { method: 'PUT', body: '{}' })).status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it('both routes refuse a request whose Host or Origin names another site', async () => {
    const proxyRoute = await import('../app/api/mcp-proxy/[id]/route');
    const serversRoute = await import('../app/api/mcp-servers/[[...path]]/route');
    const foreign = { host: 'evil.example', origin: 'http://evil.example' };
    const proxied = await proxyRoute.POST(new Request('http://evil.example/api/mcp-proxy/x', { method: 'POST', headers: foreign, body: '{}' }), { params: Promise.resolve({ id: 'x' }) });
    expect(proxied.status).toBe(403);
    const listed = await serversRoute.GET(new Request('http://evil.example/api/mcp-servers', { headers: foreign }), { params: Promise.resolve({}) });
    expect(listed.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('fails a redirect instead of carrying the headers away, and says so when upstream is down', async () => {
    const redirect = bodyOf<Server>(await api('POST', '', { name: 'R', url: `http://127.0.0.1:${upstream.port}/redirect`, headers: [{ name: 'Authorization', value: SECRET }] })).id;
    expect((await proxy(redirect, { method: 'POST', body: '{}' })).status).toBe(502);
    const down = bodyOf<Server>(await api('POST', '', { name: 'D', url: 'http://127.0.0.1:1/mcp' })).id;
    const response = await proxy(down, { method: 'POST', body: '{}' });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'ERR_MCP_SERVER_UNREACHABLE' });
  });
});
