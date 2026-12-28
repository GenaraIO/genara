import { afterEach, describe, expect, test } from 'bun:test';
import { authRoot, codegenRoot } from '../src/platform';

afterEach(() => {
  delete process.env.GENARA_AUTH_URL;
  delete process.env.GENARA_CODEGEN_URL;
});

test('hangs both backends under the front door by default', () => {
  expect(authRoot('https://app.genara.io')).toBe('https://app.genara.io/api/auth-service');
  expect(codegenRoot('https://app.genara.io')).toBe(
    'https://app.genara.io/api/code-generator-service',
  );
});

test('points at a direct port when a local stack is configured', () => {
  process.env.GENARA_AUTH_URL = 'http://localhost:3001';
  process.env.GENARA_CODEGEN_URL = 'http://localhost:3011';

  expect(authRoot('ignored')).toBe('http://localhost:3001');
  expect(codegenRoot('ignored')).toBe('http://localhost:3011');
});

// A trailing slash would produce `//login`, which some routers treat as a different path.
test('drops a trailing slash from an overridden root', () => {
  process.env.GENARA_AUTH_URL = 'http://localhost:3001/';
  expect(authRoot('ignored')).toBe('http://localhost:3001');
});

// The render route is rate limited on purpose; retrying at the poll interval only extends the ban.
test('backs off exponentially after a failure and caps the wait', async () => {
  const { backoffAfter, MAX_BACKOFF_MS } = await import('../../../services/render-sync/src/watch');

  expect(backoffAfter(0, 5_000)).toBe(10_000);
  expect(backoffAfter(10_000, 5_000)).toBe(20_000);
  expect(backoffAfter(90_000, 5_000)).toBe(MAX_BACKOFF_MS);
});

test('still names the status when the error body cannot be read', async () => {
  const { login } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  const unreadable = new Response(null, { status: 502 });
  unreadable.text = () => Promise.reject(new Error('stream broke'));
  globalThis.fetch = (async () => unreadable) as unknown as typeof fetch;
  try {
    await expect(login('https://app.genara.io', 'a@b.c', 'pw')).rejects.toThrow('login failed (502): ');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('lists the projects page by page until the total is reached, skipping rows without an id', async () => {
  const { fetchProjects } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    const page = new URL(String(url)).searchParams.get('page');
    const rows = page === '1' ? [{ id: 'a', name: 'A', slug: 'a' }, { name: 'no id' }] : [{ id: 'b', slug: 'b' }];
    return new Response(JSON.stringify({ data: rows, total: 2 }));
  }) as unknown as typeof fetch;
  try {
    const projects = await fetchProjects({ apiBase: 'https://app.genara.io', pat: 'genara_pat_ci' });

    expect(projects).toEqual([{ id: 'a', name: 'A', slug: 'a' }, { id: 'b', name: 'b', slug: 'b' }]);
    expect(urls).toEqual(['https://app.genara.io/api/project-service?page=1&limit=100', 'https://app.genara.io/api/project-service?page=2&limit=100']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('stops on an empty page and on an answer that is not a list', async () => {
  const { fetchProjects } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: 'nope', total: 9 }))) as unknown as typeof fetch;
  try {
    expect(await fetchProjects({ apiBase: 'https://x', pat: 'genara_pat_ci' })).toEqual([]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a 401 anywhere is the not-logged-in error and carries the scope header', async () => {
  const { login } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('no', { status: 401, headers: { 'www-authenticate': 'scope=x' } })) as unknown as typeof fetch;
  try {
    await expect(login('https://x', 'a', 'b')).rejects.toMatchObject({ code: 'not_logged_in', message: 'login failed (401): no [scope=x]' });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('reads one project by id', async () => {
  const { fetchProject } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ id: 'p 1', name: 'Shop', slug: 'shop', namespaceId: 'n' }));
  }) as unknown as typeof fetch;
  try {
    expect(await fetchProject({ apiBase: 'https://x', pat: 'genara_pat_ci' }, 'p 1')).toEqual({ id: 'p 1', name: 'Shop', slug: 'shop' });
    expect(urls).toEqual(['https://x/api/project-service/p%201']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

describe('a platform whose projects come without a slug', () => {
  const realFetch = globalThis.fetch;
  const credentials = { apiBase: 'https://x', pat: 'genara_pat_ci' };
  const calls: { url: string; body: unknown }[] = [];
  const answerWith = (rows: unknown, addresses: () => Response): void => {
    calls.length = 0;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) });
      return String(url).endsWith('/projects/addresses') ? addresses() : Response.json(rows);
    }) as unknown as typeof fetch;
  };
  const shop = { projectId: 'p1', namespaceId: 'n1', slug: 'shop', address: ['ada', 'shop'], memberIds: ['u1'] };
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test('gets slug and owner from the address call, asked only for the rows without one', async () => {
    const { fetchProject, fetchProjects } = await import('../src/platform');
    answerWith({ data: [{ id: 'p1', name: 'Shop' }, { id: 'p2', name: 'Own', slug: 'own' }], total: 2 }, () => Response.json({ projects: [shop] }));
    expect(await fetchProjects(credentials)).toEqual([{ id: 'p1', name: 'Shop', slug: 'shop', owner: { id: 'n1', name: 'ada' } }, { id: 'p2', name: 'Own', slug: 'own' }]);
    expect(calls[1]).toEqual({ url: 'https://x/api/permission-service/projects/addresses', body: { projectIds: ['p1'] } });

    answerWith({ id: 'p1', name: 'Shop' }, () => Response.json({ projects: [shop] }));
    expect((await fetchProject(credentials, 'p1')).slug).toBe('shop');
  });

  test('completes a list, a page and one project, the slug right after the name', async () => {
    const { completeProjects } = await import('../src/platform');
    const row = { id: 'p1', name: 'Shop', tags: [] };
    const full = { id: 'p1', name: 'Shop', slug: 'shop', namespaceId: 'n1', address: ['ada', 'shop'], tags: [] };
    answerWith(null, () => Response.json({ projects: [shop] }));
    expect(await completeProjects(credentials, [row])).toEqual([full]);
    expect(await completeProjects(credentials, { data: [row], total: 1 })).toEqual({ data: [full], total: 1 });
    expect(Object.keys((await completeProjects(credentials, row)) as object)).toEqual(['id', 'name', 'slug', 'namespaceId', 'address', 'tags']);
  });

  test('sends nothing when nothing is missing, and leaves a project without an address as it is', async () => {
    const { completeProjects } = await import('../src/platform');
    answerWith(null, () => Response.json({ projects: [] }));
    for (const answer of [null, { success: true }, [], { id: 'p1', slug: 'shop' }]) expect(await completeProjects(credentials, answer)).toEqual(answer);
    expect(calls).toEqual([]);
    expect(await completeProjects(credentials, { id: 'p1', name: 'Shop' })).toEqual({ id: 'p1', name: 'Shop' });
  });

  test('takes an older platform without the call, and reports every other refusal', async () => {
    const { completeProjects } = await import('../src/platform');
    answerWith(null, () => new Response('{}', { status: 404 }));
    expect(await completeProjects(credentials, { id: 'p1', name: 'Shop' })).toEqual({ id: 'p1', name: 'Shop' });
    answerWith(null, () => new Response('{"code":"ERR_FORBIDDEN"}', { status: 403 }));
    await expect(completeProjects(credentials, { id: 'p1', name: 'Shop' })).rejects.toThrow('project addresses failed (403): ERR_FORBIDDEN');
  });
});

test('a project answer without an id is an error', async () => {
  const { fetchProject } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ name: 'Shop' }))) as unknown as typeof fetch;
  try {
    await expect(fetchProject({ apiBase: 'https://x', pat: 'genara_pat_ci' }, 'p-1')).rejects.toMatchObject({ code: 'http_error' });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a failing project lookup names the status', async () => {
  const { fetchProject } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('gone', { status: 404 })) as unknown as typeof fetch;
  try {
    await expect(fetchProject({ apiBase: 'https://x', pat: 'genara_pat_ci' }, 'p-1')).rejects.toMatchObject({ message: 'project failed (404): gone' });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('reads code and detail from a JSON error body and keeps any other body as text', async () => {
  const { formatErrorBody } = await import('../src/platform');
  expect(formatErrorBody('{"title":"Bad Request","status":400,"code":"ERR_VALIDATION"}')).toEqual({ code: 'ERR_VALIDATION', text: 'ERR_VALIDATION' });
  expect(formatErrorBody('{"code":"ERR_X","detail":"field a"}')).toEqual({ code: 'ERR_X', text: 'ERR_X: field a' });
  expect(formatErrorBody('{"code":"ERR_X","message":"ERR_X"}')).toEqual({ code: 'ERR_X', text: 'ERR_X' });
  expect(formatErrorBody('{"statusCode":429,"message":"ThrottlerException: Too Many Requests"}')).toEqual({ code: null, text: 'ThrottlerException: Too Many Requests' });
  expect(formatErrorBody('{"statusCode":500}')).toEqual({ code: null, text: '{"statusCode":500}' });
  expect(formatErrorBody('null')).toEqual({ code: null, text: 'null' });
  expect(formatErrorBody('boom')).toEqual({ code: null, text: 'boom' });
});

test('suggests a next step for the failures a user can fix', async () => {
  const { pickErrorHint } = await import('../src/platform');
  expect(pickErrorHint('sync', 429, null)).toContain('Wait a few minutes');
  expect(pickErrorHint('sync', 404, 'ERR_PROJECT_NOT_FOUND')).toContain('genara link --list');
  expect(pickErrorHint('sync', 422, 'ERR_EXPORT_ACCESS_UNENFORCED')).toContain('a plugin that enforces access rules');
  expect(pickErrorHint('sync', 400, 'ERR_VALIDATION')).toContain('Delete that file');
  expect(pickErrorHint('project list', 400, 'ERR_VALIDATION')).toBeNull();
  expect(pickErrorHint('sync', 500, null)).toBeNull();
});

test('a failed sync names the code and carries the hint', async () => {
  const { fetchSync } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{"title":"Bad Request","status":400,"code":"ERR_VALIDATION"}', { status: 400 })) as unknown as typeof fetch;
  try {
    await expect(fetchSync({ apiBase: 'https://x', pat: 'genara_pat_ci' }, 'p-1', {})).rejects.toMatchObject({
      message: 'sync failed (400): ERR_VALIDATION',
      hint: expect.stringContaining('.genara/spec.json'),
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('names the failing plugin of a render, even when the body is long', async () => {
  const { formatErrorBody, pickErrorHint } = await import('../src/platform');
  const body = JSON.stringify({
    title: 'Unprocessable Entity',
    status: 422,
    code: 'ERR_RENDER_FAILED',
    params: { plugins: ['genara/fastapi-service'], logs: { 'genara/python': ['info: ok'], 'genara/fastapi-service': ['error: apply failed — service "Hondus" is rendered by genara/nestjs too', 7], 'genara/x': 'nope', ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`genara/p${i}`, []])) } },
  });
  expect(body.length).toBeGreaterThan(300);
  expect(formatErrorBody(body)).toEqual({ code: 'ERR_RENDER_FAILED', text: 'ERR_RENDER_FAILED\n  genara/fastapi-service: error: apply failed — service "Hondus" is rendered by genara/nestjs too' });
  expect(formatErrorBody('{"code":"ERR_X","params":null}')).toEqual({ code: 'ERR_X', text: 'ERR_X' });
  expect(formatErrorBody('x'.repeat(400)).text).toHaveLength(300);
  expect(pickErrorHint('sync', 422, 'ERR_RENDER_FAILED')).toContain('lines above');
});

test('says why a render crashed when no plugin line does', async () => {
  const { formatErrorBody } = await import('../src/platform');
  const format = (params: unknown) => formatErrorBody(JSON.stringify({ code: 'ERR_RENDER_FAILED', params })).text;
  const missing = "Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@genara-io/sdk' imported from /tmp/job/dist/plugin.js";
  const stderr = `node:internal/modules/package_json_reader:331\n  throw new ERR_MODULE_NOT_FOUND(packageName, fileURLToPath(base), null);\n        ^\n\n${missing}\n    at Object.getPackageJSONURL (node:internal)\n\nNode.js v24.1.0\n`;
  expect(format({ plugins: [], logs: {}, crashed: 'crashed (exit 1)', stderr })).toBe(`ERR_RENDER_FAILED\n  crashed (exit 1): ${missing}`);
  expect(format({ crashed: 'crashed (signal SIGABRT)', stderr: '<--- Last few GCs --->\nFATAL ERROR: Reached heap limit\n 1: 0x1 node\n' })).toBe('ERR_RENDER_FAILED\n  crashed (signal SIGABRT): FATAL ERROR: Reached heap limit');
  expect(format({ crashed: 'crashed (exit 1)', stderr: 'The plugins wrote too much to disk.\n' })).toBe('ERR_RENDER_FAILED\n  crashed (exit 1): The plugins wrote too much to disk.');
  expect(format({ crashed: 'timeout' })).toBe('ERR_RENDER_FAILED\n  timeout');
  expect(format({ crashed: 7, stderr })).toBe('ERR_RENDER_FAILED');
});

test('says which address answered with something that is not JSON', async () => {
  const { fetchProject } = await import('../src/platform');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    const page = new Response('<html>dev server</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(page, 'url', { value: 'http://localhost:3999/p-1' });
    return page;
  }) as unknown as typeof fetch;
  try {
    await expect(fetchProject({ apiBase: 'https://app.genara.io', pat: 'x' }, 'p-1')).rejects.toThrow(
      'http://localhost:3999/p-1 answered 200 with text/html, not JSON',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});
