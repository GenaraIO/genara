import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'genara-oss-model-'));
process.env.GENARA_HOME = home;

const { handleApiRequest } = await import('./api/router');
const { forwardModelRequest, getModelFile, buildUpstreamBody } = await import('../../lib/model');
const { checkLocalRequest, readExtraHosts } = await import('../../lib/local-guard');

const SECRET = 'sk-test-secret-123';

type Seen = { method: string; url: string; authorization: string | null; body: string };
let seen: Seen[] = [];
let releaseSecondChunk: () => void = () => undefined;
let secondChunk = new Promise<void>((resolve) => (releaseSecondChunk = resolve));

const upstream = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    seen.push({ method: request.method, url: url.pathname, authorization: request.headers.get('authorization'), body: await request.text() });
    if (url.pathname === '/v1/models') return Response.json({ data: [{ id: 'model-b' }, { id: 'model-a' }] });
    if (url.pathname === '/v1/redirect') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:1/steal' } });
    if (url.pathname === '/v1/chat/completions') {
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"one"}}]}\n\n'));
          await secondChunk;
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"two"}}]}\n\ndata: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response('nope', { status: 401 });
  },
});

const base = `http://127.0.0.1:${upstream.port}/v1`;
const api = (method: string, body: Record<string, unknown> = {}) => handleApiRequest({ method, segments: ['model', 'connection'], query: new URLSearchParams(), body });
const post = (path: string, body: unknown) => forwardModelRequest(new Request(`http://127.0.0.1/api/model/v1/${path}`, { method: 'POST', body: JSON.stringify(body) }), path);
const get = (path: string) => forwardModelRequest(new Request(`http://127.0.0.1/api/model/v1/${path}`), path);

afterEach(() => {
  seen = [];
  secondChunk = new Promise<void>((resolve) => (releaseSecondChunk = resolve));
});
afterAll(async () => {
  await upstream.stop(true);
});

describe('model connection routes', () => {
  it('says nothing is configured before the first save', async () => {
    expect((await api('GET')).body).toEqual({ configured: false, hasKey: false });
  });

  it('saves with a key, answers without it, and writes the file with mode 0600', async () => {
    const saved = await api('PUT', { provider: 'custom', baseUrl: `${base}/`, model: 'model-a', apiKey: SECRET });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain(SECRET);
    const read = await api('GET');
    expect(JSON.stringify(read.body)).not.toContain(SECRET);
    expect(read.body).toMatchObject({ configured: true, provider: 'custom', baseUrl: base, model: 'model-a', hasKey: true });
    expect(statSync(getModelFile()).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(getModelFile(), 'utf8')).apiKey).toBe(SECRET);
  });

  it('keeps the saved key when a save leaves it out and drops it on null', async () => {
    await api('PUT', { provider: 'custom', baseUrl: base, model: 'model-b' });
    expect((await api('GET')).body).toMatchObject({ model: 'model-b', hasKey: true });
    await api('PUT', { provider: 'custom', baseUrl: base, model: 'model-b', apiKey: null });
    expect((await api('GET')).body).toMatchObject({ hasKey: false });
    await api('PUT', { provider: 'custom', baseUrl: base, model: 'model-a', apiKey: SECRET });
  });

  it('refuses an address that is no http or https URL, and an unknown provider', async () => {
    const bad = await api('PUT', { baseUrl: 'ftp://example.com/v1' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('ERR_MODEL_BASE_URL_INVALID');
    expect((await api('PUT', {})).status).toBe(400);
    const provider = await api('PUT', { provider: 'nope', baseUrl: base });
    expect(JSON.stringify(provider.body)).toContain('ERR_MODEL_PROVIDER_INVALID');
    expect((await api('GET')).body).toMatchObject({ baseUrl: base });
  });

  it('answers 501 for any other model route', async () => {
    const other = await handleApiRequest({ method: 'GET', segments: ['model', 'other'], query: new URLSearchParams(), body: {} });
    expect(other.status).toBe(501);
  });
});

describe('model proxy', () => {
  it('lists the models of the saved address with the key as a bearer token', async () => {
    const response = await get('models');
    expect(response.status).toBe(200);
    expect(((await response.json()) as { data: unknown[] }).data).toHaveLength(2);
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/v1/models', authorization: `Bearer ${SECRET}` });
  });

  it('passes a stream through as it arrives, not after it ends', async () => {
    const response = await post('chat/completions', { model: 'model-a', stream: true, messages: [] });
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('"one"');
    releaseSecondChunk();
    let rest = '';
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) rest += new TextDecoder().decode(chunk.value);
    expect(rest).toContain('"two"');
    expect(rest).toContain('[DONE]');
    expect(seen[0]?.authorization).toBe(`Bearer ${SECRET}`);
  });

  it('fills the saved model into a chat that names none and leaves a named one alone', async () => {
    releaseSecondChunk();
    await (await post('chat/completions', { stream: true, messages: [] })).text();
    await (await post('chat/completions', { model: 'mine', messages: [] })).text();
    expect(JSON.parse(seen[0]!.body).model).toBe('model-a');
    expect(JSON.parse(seen[1]!.body).model).toBe('mine');
  });

  it('forwards an upstream refusal with its status', async () => {
    await api('PUT', { provider: 'custom', baseUrl: `http://127.0.0.1:${upstream.port}/other`, model: 'm', apiKey: 'wrong' });
    const response = await get('models');
    expect(response.status).toBe(401);
    await api('PUT', { provider: 'custom', baseUrl: base, model: 'model-a', apiKey: SECRET });
  });

  it('forwards nothing but the two model calls and the right methods', async () => {
    expect((await get('files')).status).toBe(404);
    expect((await post('models', {})).status).toBe(405);
    expect((await get('chat/completions')).status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it('refuses a body that is no JSON object', async () => {
    const response = await forwardModelRequest(new Request('http://127.0.0.1/x', { method: 'POST', body: 'not json' }), 'chat/completions');
    expect(response.status).toBe(400);
    expect(buildUpstreamBody('[1]', 'm')).toBeNull();
  });

  it('does not follow a redirect with the key, and answers 502 for a dead address', async () => {
    await api('PUT', { provider: 'custom', baseUrl: `${base}/redirect-root`, model: 'm', apiKey: SECRET });
    const dead = await forwardModelRequest(new Request('http://127.0.0.1/x'), 'models', () => Promise.reject(new Error('down')));
    expect(dead.status).toBe(502);
    const redirected = await forwardModelRequest(new Request('http://127.0.0.1/x'), 'models', async (_url, init) => {
      expect(init.redirect).toBe('error');
      throw new TypeError('redirect');
    });
    expect(redirected.status).toBe(502);
  });

  it('answers 409 once the connection is removed', async () => {
    expect((await api('DELETE')).status).toBe(204);
    expect((await get('models')).status).toBe(409);
    expect((await api('GET')).body).toEqual({ configured: false, hasKey: false });
  });
});

describe('local guard', () => {
  const request = (headers: Record<string, string>) => new Request('http://127.0.0.1:3000/api/model/connection', { method: 'PUT', headers });

  it('lets a loopback host with or without a loopback origin through', () => {
    expect(checkLocalRequest(request({ host: '127.0.0.1:3000' }))).toBeUndefined();
    expect(checkLocalRequest(request({ host: 'localhost:3000', origin: 'http://localhost:3000' }))).toBeUndefined();
  });

  it('refuses a foreign origin and a rebound host', () => {
    expect(checkLocalRequest(request({ host: '127.0.0.1:3000', origin: 'https://evil.example' }))?.status).toBe(403);
    expect(checkLocalRequest(request({ host: 'evil.example' }))?.status).toBe(403);
  });

  it('reads extra hosts from the environment list', () => {
    expect(readExtraHosts(' Genara.internal , ,[fd00::1]')).toEqual(['genara.internal', '[fd00::1]']);
  });
});
