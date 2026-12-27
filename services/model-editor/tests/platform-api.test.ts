import { afterAll, expect, test } from 'bun:test';
import { callPlatformProjectApi } from '../../../packages/cli-kit/src/platform';

const seen: { method: string; path: string; auth: string | null; body: string }[] = [];
const fake = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
    const url = new URL(request.url);
    seen.push({ method: request.method, path: url.pathname + url.search, auth: request.headers.get('authorization'), body: await request.text() });
    if (url.pathname.endsWith('/gone')) return Response.json({ code: 'ERR_NOT_FOUND', message: 'no such thing' }, { status: 404 });
    if (url.pathname.endsWith('/denied')) return new Response('no', { status: 401 });
    return Response.json({ ok: true }, { status: request.method === 'POST' ? 201 : 200 });
  },
});
afterAll(() => fake.stop(true));

const credentials = { apiBase: `http://127.0.0.1:${fake.port}`, pat: 'genara_pat_x' } as never;

test('maps the local project paths under the project service, with the login and the body', async () => {
  const answer = await callPlatformProjectApi(credentials, { method: 'POST', segments: ['project', 'shop', 'services'], query: { cascade: 'true' }, body: { name: 'a' } });
  expect(answer).toEqual({ status: 201, body: { ok: true } });
  expect(seen.at(-1)).toEqual({ method: 'POST', path: '/api/project-service/shop/services?cascade=true', auth: 'Bearer genara_pat_x', body: '{"name":"a"}' });

  await callPlatformProjectApi(credentials, { method: 'GET', segments: ['project'], query: { limit: '200' } });
  expect(seen.at(-1)!.path).toBe('/api/project-service?limit=200');

  // The rendered client calls the paths of the model, which name the service project-service.
  await callPlatformProjectApi(credentials, { method: 'GET', segments: ['project-service', 'shop', 'services'] });
  expect(seen.at(-1)!.path).toBe('/api/project-service/shop/services');
});

test('hands a refusal back as an answer, and a rejected login as an error', async () => {
  expect(await callPlatformProjectApi(credentials, { method: 'GET', segments: ['project', 'gone'] })).toEqual({ status: 404, body: { code: 'ERR_NOT_FOUND', message: 'no such thing' } });
  await expect(callPlatformProjectApi(credentials, { method: 'GET', segments: ['project', 'denied'] })).rejects.toMatchObject({ code: 'not_logged_in', hint: expect.stringContaining('genara login') });
});

test('sends a call of another service of the model to its own path under the front door', async () => {
  await callPlatformProjectApi(credentials, { method: 'GET', segments: ['history-service', 'feed'], query: { projectId: 'p-1' } });
  expect(seen.at(-1)!.path).toBe('/api/history-service/feed?projectId=p-1');
});

test('a call only the local model answers is refused with the way to a local project, nothing is sent', async () => {
  for (const service of ['project-local', 'history-local']) {
    await expect(callPlatformProjectApi(credentials, { method: 'GET', segments: [service, 'defaults'] })).rejects.toThrow('only for a project kept on this computer');
  }
});
