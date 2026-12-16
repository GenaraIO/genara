import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, parseJsonOrToon } from './support';
import { sessionBackend } from './support';
import { listCatalogPlugins, listPluginVersions } from '../src/index';

const credentials = {
  apiBase: 'https://app.genara.io',
  sessionId: 'test-session',
  userId: 'user-1',
  email: 'someone@example.com',
};

const handler = createMcpHandler(() => createServer(sessionBackend(credentials)));

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { method: string; path: string; body?: Record<string, unknown> };

const PIN_NS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KNOWN = ['monorepo-base', 'helm-chart', 'prisma', 'prettier', 'job-in-service', 'gitlab-ce', 'nestjs-service'];
const pinOf = (name: string) => `${PIN_NS}/${name}`;

// project-service answers `answer`; the catalog the names come from is answered here and not recorded as a call.
function stubProjectService(answer: { status: number; body: unknown }, catalogStatus = 200) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/api/plugin-service/catalog') {
      return new Response(
        JSON.stringify(KNOWN.map((name) => ({ id: `genara/${name}`, path: `genara/${name}`, artifactId: pinOf(name), version: '1.0.0', description: 'x' }))),
        { status: catalogStatus, headers: { 'content-type': 'application/json' } },
      );
    }
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/project-service', ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const text = await response.text();
  const frame = text.split('\n').find((line) => line.startsWith('data:'));
  const parsed = JSON.parse(frame ? frame.slice(5) : text) as {
    result?: { isError?: boolean; content?: { text: string }[] };
  };
  return {
    isError: parsed.result?.isError === true,
    text: (parsed.result?.content ?? []).map((block) => block.text).join('\n'),
  };
}

const installation = (pluginId: string, extra: Record<string, unknown> = {}) => ({
  pluginId,
  version: '1.0.0',
  enabled: true,
  config: { options: {}, rules: {} },
  serviceIds: [],
  updatedAt: '2026-10-02T00:00:00.000Z',
  ...extra,
});

describe('plugins', () => {
  test('list_plugins answers id, switch, scope and the two config layers, nothing else', async () => {
    stubProjectService({ status: 200, body: [installation(pinOf('monorepo-base'))] });
    const { text } = await callTool('list_plugins', { projectId: 'p-1' });
    expect(parseJsonOrToon(text)).toEqual([
      { pluginId: 'genara/monorepo-base', enabled: true, serviceIds: [], config: { options: {}, rules: {} }, serviceConfig: {} },
    ]);
  });

  test('list_plugins shows the path project-service resolved, also for a pin the catalog does not list', async () => {
    stubProjectService({
      status: 200,
      body: [
        installation(pinOf('monorepo-base'), { pluginPath: 'genara/monorepo-base' }),
        installation(`${PIN_NS}/withdrawn`, { pluginPath: 'acme/team-x/withdrawn' }),
        installation(`${PIN_NS}/unresolved`),
      ],
    });
    const { text } = await callTool('list_plugins', { projectId: 'p-1' });
    expect((parseJsonOrToon(text) as { pluginId: string }[]).map((entry) => entry.pluginId)).toEqual([
      'genara/monorepo-base',
      'acme/team-x/withdrawn',
      `${PIN_NS}/unresolved`,
    ]);
    expect(text).not.toContain('pluginPath');
  });

  test('update_plugin forwards config and serviceConfig and answers the stored layers', async () => {
    const calls = stubProjectService({
      status: 200,
      body: installation(pinOf('helm-chart'), {
        config: { options: { replicas: 2 }, rules: {} },
        serviceConfig: { 'svc-1': { options: { replicas: 5 } } },
      }),
    });
    const { text } = await callTool('update_plugin', {
      projectId: 'p-1',
      pluginId: 'genara/helm-chart',
      config: { options: { replicas: 2 } },
      serviceConfig: { 'svc-1': { options: { replicas: 5 } } },
    });
    expect(calls).toEqual([
      {
        method: 'PATCH',
        path: `/p-1/plugins/${PIN_NS}/helm-chart`,
        body: { config: { options: { replicas: 2 } }, serviceConfig: { 'svc-1': { options: { replicas: 5 } } } },
      },
    ]);
    expect(parseJsonOrToon(text)).toEqual({
      pluginId: 'genara/helm-chart',
      enabled: true,
      serviceIds: [],
      config: { options: { replicas: 2 }, rules: {} },
      serviceConfig: { 'svc-1': { options: { replicas: 5 } } },
    });
  });

  test('update_plugin forwards groups of services and refuses a group without services', async () => {
    const groups = [{ name: 'api', serviceIds: ['svc-1', 'svc-2'] }];
    const calls = stubProjectService({ status: 200, body: installation(pinOf('helm-chart'), { config: { options: { groups }, rules: {} } }) });
    await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart', config: { options: { groups } } });
    expect(calls[0]!.body).toEqual({ config: { options: { groups } } });
    const refused = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart', config: { options: { groups: [{ name: 'api', serviceIds: [] }] } } });
    expect(refused.isError).toBe(true);
  });

  test('update_plugin moves a bare option such as config.groups into config.options', async () => {
    const groups = [{ name: 'api', serviceIds: ['svc-1'] }];
    const calls = stubProjectService({ status: 200, body: installation(pinOf('helm-chart'), { config: { options: { groups, replicas: 2 }, rules: {} } }) });
    await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart', config: { groups, options: { replicas: 2 } } });
    expect(calls[0]!.body).toEqual({ config: { options: { groups, replicas: 2 } } });
  });

  test('update_plugin names the right place for an argument sent inside config', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('helm-chart')) });
    const refused = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart', config: { serviceIds: ['svc-1'] } });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('go next to config');
    expect(calls).toEqual([]);
  });

  test('update_plugin keeps the stored options in a concise answer', async () => {
    const groups = [{ name: 'api', serviceIds: ['svc-1'] }];
    stubProjectService({ status: 200, body: installation(pinOf('helm-chart'), { config: { options: { groups }, rules: {} } }) });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart', enabled: true, responseFormat: 'concise' });
    expect(JSON.parse(text).config).toEqual({ options: { groups }, rules: {} });
  });

  test('update_plugin passes the switch on and names what came along', async () => {
    const calls = stubProjectService({
      status: 200,
      body: installation(pinOf('prisma'), { alsoEnabled: [pinOf('nestjs-service')] }),
    });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prisma', enabled: true });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/prisma`, body: { enabled: true } }]);
    expect(parseJsonOrToon(text)).toEqual({
      pluginId: 'genara/prisma',
      enabled: true,
      serviceIds: [],
      config: { options: {}, rules: {} },
      serviceConfig: {},
      alsoEnabled: ['genara/nestjs-service'],
    });
  });

  test('update_plugin takes a pin as well and sends it unchanged', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('prisma')) });
    await callTool('update_plugin', { projectId: 'p-1', pluginId: pinOf('prisma'), enabled: true });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/prisma`, body: { enabled: true } }]);
  });

  describe('update_plugin for a plugin the catalog no longer lists', () => {
    const GONE = `${PIN_NS}/withdrawn`;
    const stubInstalled = (installed: Record<string, unknown>[]) => {
      const calls: Call[] = [];
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.pathname === '/api/plugin-service/catalog') return json([]);
        const method = init?.method ?? 'GET';
        calls.push({ method, path: url.pathname.replace('/api/project-service', ''), body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return json(method === 'GET' ? installed : installation(GONE, { enabled: false, pluginPath: 'acme/withdrawn' }));
      }) as typeof fetch;
      return calls;
    };

    test('switches it off by the path the project shows, found among its installations', async () => {
      const calls = stubInstalled([installation(GONE, { pluginPath: 'acme/withdrawn' })]);
      const { isError, text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'acme/withdrawn', enabled: false });
      expect(isError).toBe(false);
      expect(calls.map((c) => [c.method, c.path])).toEqual([['GET', '/p-1/plugins'], ['PATCH', `/p-1/plugins/${GONE}`]]);
      expect(parseJsonOrToon(text)).toMatchObject({ pluginId: 'acme/withdrawn', enabled: false });
    });

    test('also finds it by its pin', async () => {
      const calls = stubInstalled([installation(GONE)]);
      await callTool('update_plugin', { projectId: 'p-1', pluginId: GONE, enabled: false });
      expect(calls.at(-1)).toMatchObject({ method: 'PATCH', path: `/p-1/plugins/${GONE}` });
    });

    test('refuses a path the project never installed, and enabling still needs the catalog', async () => {
      const calls = stubInstalled([installation(GONE, { pluginPath: 'acme/withdrawn' })]);
      expect((await callTool('update_plugin', { projectId: 'p-1', pluginId: 'acme/other', enabled: false })).isError).toBe(true);
      expect((await callTool('update_plugin', { projectId: 'p-1', pluginId: 'acme/withdrawn', enabled: true })).isError).toBe(true);
      expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    });
  });

  test('update_plugin refuses a path the catalog does not list, without calling project-service', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('prisma')) });
    const { isError, text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/nothing', enabled: true });
    expect(isError).toBe(true);
    expect(text.startsWith('rejected:')).toBe(true);
    expect(calls).toEqual([]);
  });

  test('list_plugins keeps a pin the catalog does not list, and still lists when the catalog cannot be read', async () => {
    stubProjectService({ status: 200, body: [installation(pinOf('withdrawn')), installation(pinOf('prisma'))] });
    const named = parseJsonOrToon((await callTool('list_plugins', { projectId: 'p-1' })).text) as { pluginId: string }[];
    expect(named.map((entry) => entry.pluginId)).toEqual([pinOf('withdrawn'), 'genara/prisma']);

    stubProjectService({ status: 200, body: [installation(pinOf('prisma'))] }, 503);
    const bare = parseJsonOrToon((await callTool('list_plugins', { projectId: 'p-1' })).text) as { pluginId: string }[];
    expect(bare.map((entry) => entry.pluginId)).toEqual([pinOf('prisma')]);
  });

  describe('remove_plugin', () => {
    test('sends a DELETE for the pin of the path and answers paths', async () => {
      const calls = stubProjectService({ status: 200, body: { pluginId: pinOf('helm-chart'), version: '1.0.0', alsoDisabled: [pinOf('prisma')] } });
      const { isError, text } = await callTool('remove_plugin', { projectId: 'p-1', pluginId: 'genara/helm-chart' });
      expect(isError).toBe(false);
      expect(calls).toEqual([{ method: 'DELETE', path: `/p-1/plugins/${PIN_NS}/helm-chart`, body: undefined }]);
      expect(parseJsonOrToon(text)).toEqual({ pluginId: 'genara/helm-chart', version: '1.0.0', alsoDisabled: ['genara/prisma'] });
    });

    test('finds a withdrawn plugin among the installations, and refuses one the project does not have', async () => {
      const GONE = `${PIN_NS}/withdrawn`;
      const calls: Call[] = [];
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.pathname === '/api/plugin-service/catalog') return json([]);
        const method = init?.method ?? 'GET';
        calls.push({ method, path: url.pathname.replace('/api/project-service', '') });
        return json(method === 'GET' ? [installation(GONE, { pluginPath: 'acme/withdrawn' })] : { pluginId: GONE, version: '0.1.0', alsoDisabled: [] });
      }) as typeof fetch;
      const { text } = await callTool('remove_plugin', { projectId: 'p-1', pluginId: 'acme/withdrawn' });
      expect(calls.map((c) => [c.method, c.path])).toEqual([['GET', '/p-1/plugins'], ['DELETE', `/p-1/plugins/${GONE}`]]);
      expect(parseJsonOrToon(text)).toEqual({ pluginId: GONE, version: '0.1.0', alsoDisabled: [] });
      expect((await callTool('remove_plugin', { projectId: 'p-1', pluginId: 'acme/other' })).isError).toBe(true);
      expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    });
  });

  test('update_plugin leaves alsoEnabled out when nothing came along', async () => {
    stubProjectService({ status: 200, body: installation(pinOf('prettier'), { enabled: false }) });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prettier', enabled: false });
    expect(parseJsonOrToon(text)).toEqual({
      pluginId: 'genara/prettier',
      enabled: false,
      serviceIds: [],
      config: { options: {}, rules: {} },
      serviceConfig: {},
    });
  });

  test('update_plugin forwards the cron job choice and reports it only when there is one', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('job-in-service'), { cronJobIds: ['job-1'] }) });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/job-in-service', cronJobIds: ['job-1'] });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/job-in-service`, body: { cronJobIds: ['job-1'] } }]);
    expect(parseJsonOrToon(text).cronJobIds).toEqual(['job-1']);
  });

  test('update_plugin forwards the database choice and reports it only when there is one', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('prisma'), { databaseIds: ['db-1'] }) });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prisma', databaseIds: ['db-1'] });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/prisma`, body: { databaseIds: ['db-1'] } }]);
    expect(parseJsonOrToon(text).databaseIds).toEqual(['db-1']);
  });

  test('update_plugin forwards the tool choice and reports it only when there is one', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('gitlab-ce'), { toolIds: ['t-git'] }) });
    const { text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/gitlab-ce', toolIds: ['t-git'] });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/gitlab-ce`, body: { toolIds: ['t-git'] } }]);
    expect(parseJsonOrToon(text).toolIds).toEqual(['t-git']);
  });

  test('update_plugin forwards the pinned version', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('prisma'), { version: '2.1.0' }) });
    await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prisma', version: '2.1.0' });
    expect(calls).toEqual([{ method: 'PATCH', path: `/p-1/plugins/${PIN_NS}/prisma`, body: { version: '2.1.0' } }]);
  });

  test('update_plugin refuses a version range before any request leaves', async () => {
    const calls = stubProjectService({ status: 200, body: installation(pinOf('prisma')) });
    const { isError } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prisma', version: '^2.1.0' });
    expect(isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test('a yanked version is answered as rejected, not refused', async () => {
    stubProjectService({ status: 409, body: { code: 'ERR_PLUGIN_VERSION_YANKED' } });
    const { isError, text } = await callTool('update_plugin', { projectId: 'p-1', pluginId: 'genara/prisma', version: '2.0.0' });
    expect(isError).toBe(true);
    expect(text.startsWith('rejected:')).toBe(true);
  });

  test('a refused toggle reaches the caller as an error', async () => {
    stubProjectService({
      status: 400,
      body: { code: 'ERR_PLUGIN_DEPENDENCY_REQUIRED_BY', pluginId: 'genara/monorepo-base', requiredBy: ['genara/prisma'] },
    });
    const { isError } = await callTool('update_plugin', {
      projectId: 'p-1',
      pluginId: 'genara/monorepo-base',
      enabled: false,
    });
    expect(isError).toBe(true);
  });
});

type Answer = { status: number; body: unknown };

// One answer for every call, or a function that picks one by path.
function stubPluginService(answer: Answer | ((path: string) => Answer)) {
  const calls: { method: string; path: string }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push({ method: init?.method ?? 'GET', path: url.pathname });
    const picked = typeof answer === 'function' ? answer(url.pathname) : answer;
    return new Response(JSON.stringify(picked.body), {
      status: picked.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

const NS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const v2Manifest = {
  manifestVersion: 2,
  id: 'genara/helm-chart',
  version: '1.4.0',
  displayName: 'Helm chart',
  description: 'Renders a chart.',
  vendor: 'Genara',
  contributes: {
    options: [
      { key: 'useHpa', label: 'HPA', kind: 'boolean', default: false },
      { key: 'replicas', label: 'Replicas', description: 'How many.', kind: 'number', default: 2, min: 1, max: 20 },
      { key: 'style', label: 'Style', kind: 'enum', default: 'plain', values: [{ value: 'plain', label: 'Plain' }, { value: 'umbrella', label: 'Umbrella' }] },
      { key: 'extra', label: 'Extra', kind: 'paths', default: [], maxEntries: 5 },
      { key: 'hosts', label: 'Hosts', kind: 'texts', default: ['a.example.com'], pattern: '[a-z.]+', maxLength: 60, maxEntries: 3 },
      { key: 'groups', label: 'Groups', kind: 'serviceGroups', default: [], maxGroups: 4 },
      { key: 'files', label: 'Files', kind: 'groups', of: 'databases', default: [], maxGroups: 3 },
    ],
    rules: [{ id: 'no-latest-tag', label: 'No latest', default: 'error' }],
  },
  deprecationNote: 'Use genara/helm-chart-v2',
};

describe('plugin catalog', () => {
  test('list_catalog_plugins answers the compact manifest: options with bounds, rules with default, no labels', async () => {
    const calls = stubPluginService({ status: 200, body: [v2Manifest] });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    expect(calls).toEqual([{ method: 'GET', path: '/api/plugin-service/catalog' }]);
    expect(parseJsonOrToon(text)).toEqual([
      {
        id: 'genara/helm-chart',
        name: 'Helm chart',
        description: 'Renders a chart.',
        version: '1.4.0',
        deprecated: 'Use genara/helm-chart-v2',
        options: [
          { key: 'useHpa', type: 'boolean', default: false },
          { key: 'replicas', type: 'number', default: 2, min: 1, max: 20 },
          { key: 'style', type: 'enum', default: 'plain', values: ['plain', 'umbrella'] },
          { key: 'extra', type: 'paths', default: [], maxEntries: 5 },
          { key: 'hosts', type: 'texts', default: ['a.example.com'], maxEntries: 3, pattern: '[a-z.]+', maxLength: 60 },
          { key: 'groups', type: 'serviceGroups', default: [], maxGroups: 4 },
          { key: 'files', type: 'groups', default: [], maxGroups: 3, of: 'databases' },
        ],
        rules: [{ id: 'no-latest-tag', default: 'error' }],
      },
    ]);
  });

  test('list_catalog_plugins names how a plugin runs jobs, and only then', async () => {
    stubPluginService({
      status: 200,
      body: [
        { id: 'genara/job-workload', displayName: 'Job workload', description: 'd', contributes: { jobRuntimes: [{ id: 'workload', name: 'Own workload', mark: 'Wl', description: 'A CronJob.', default: true }] } },
        { id: 'genara/zod', displayName: 'Zod', description: 'd', contributes: { options: [] } },
      ],
    });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    const [runner, other] = parseJsonOrToon(text);
    expect(runner.jobRuntimes).toEqual([{ id: 'workload', name: 'Own workload', description: 'A CronJob.', default: true }]);
    expect(other).not.toHaveProperty('jobRuntimes');
  });

  test('list_catalog_plugins names the tool a plugin is for and its endpoints, and only then', async () => {
    const externalTool = { name: 'GitLab CE', description: 'The code host.', endpoints: [{ key: 'api', name: 'REST API' }] };
    stubPluginService({
      status: 200,
      body: [
        { id: 'genara/gitlab-ce', displayName: 'GitLab CE', description: 'd', contributes: { externalTool } },
        { id: 'genara/zod', displayName: 'Zod', description: 'd', contributes: { options: [] } },
      ],
    });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    const [tool, other] = parseJsonOrToon(text);
    expect(tool.externalTool).toEqual(externalTool);
    expect(other).not.toHaveProperty('externalTool');
  });

  test('list_catalog_plugins names the database engines a plugin offers, and only then', async () => {
    stubPluginService({
      status: 200,
      body: [
        { id: 'genara/prisma', displayName: 'Prisma', description: 'd', contributes: { persistence: [{ id: 'postgresql', scope: 'relational', binding: 'database', name: 'PostgreSQL', mark: 'Pg', description: 'x' }] } },
        { id: 'genara/zod', displayName: 'Zod', description: 'd', contributes: { options: [] } },
      ],
    });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    const [store, other] = parseJsonOrToon(text);
    expect(store.engines).toEqual([{ id: 'postgresql', name: 'PostgreSQL', kind: 'relational', binding: 'database' }]);
    expect(other).not.toHaveProperty('engines');
  });

  test('list_catalog_plugins also reads the v1 shape, and leaves absent keys out', async () => {
    stubPluginService({
      status: 200,
      body: [
        {
          id: 'legacy',
          name: 'Legacy',
          description: 'Old shape.',
          options: [{ key: 'on', label: 'On', kind: 'boolean', default: true }],
          rules: [{ id: 'r', label: 'R', default: 'warn' }],
          deprecationNote: null,
        },
        { id: 'bare', description: 'Nothing configurable.' },
      ],
    });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    expect(parseJsonOrToon(text)).toEqual([
      {
        id: 'legacy',
        name: 'Legacy',
        description: 'Old shape.',
        options: [{ key: 'on', type: 'boolean', default: true }],
        rules: [{ id: 'r', default: 'warn' }],
      },
      { id: 'bare', name: 'bare', description: 'Nothing configurable.', options: [], rules: [] },
    ]);
  });

  test('list_catalog_plugins names a plugin by its path, whatever the manifest id still says', async () => {
    stubPluginService({
      status: 200,
      body: [{ id: 'genara/old', path: 'genara/old', artifactId: `${NS}/old`, name: 'Old', description: 'Still reverse-DNS inside.', options: [], rules: [] }],
    });
    const { text } = await callTool('list_catalog_plugins', { view: 'full' });
    expect(parseJsonOrToon(text)).toEqual([{ id: 'genara/old', name: 'Old', description: 'Still reverse-DNS inside.', options: [], rules: [] }]);
  });

  const LOOKUP = (path: string) => path.includes('/artifact-lookup');

  test('list_plugin_versions answers date, yanked and note, each only when it applies', async () => {
    const calls = stubPluginService((path) => ({
      status: 200,
      body: LOOKUP(path) ? { artifactId: `${NS}/helm-chart` } : [
        { version: '1.4.0', publishedAt: '2026-11-02T10:00:00.000Z', yanked: false, deprecationNote: null },
        { version: '1.3.0', publishedAt: '2026-10-01T09:00:00.000Z', yanked: true, deprecationNote: null },
        { version: '1.2.0', publishedAt: '2026-09-01T09:00:00.000Z', yanked: false, deprecationNote: 'Use 1.4.0' },
      ],
    }));
    const { text } = await callTool('list_plugin_versions', { pluginId: 'genara/helm-chart' });
    expect(calls).toEqual([
      { method: 'GET', path: '/api/plugin-service/artifact-lookup' },
      { method: 'GET', path: `/api/plugin-service/artifacts/${NS}/helm-chart` },
    ]);
    expect(parseJsonOrToon(text)).toEqual([
      { version: '1.4.0', published: '2026-11-02' },
      { version: '1.3.0', published: '2026-10-01', yanked: true },
      { version: '1.2.0', published: '2026-09-01', deprecationNote: 'Use 1.4.0' },
    ]);
  });

  test('a plugin whose versions are all yanked still lists them', async () => {
    stubPluginService((path) => ({
      status: 200,
      body: LOOKUP(path) ? { artifactId: `${NS}/gone` } : [{ version: '1.0.0', publishedAt: '2026-09-01T09:00:00.000Z', yanked: true, deprecationNote: null }],
    }));
    const { isError, text } = await callTool('list_plugin_versions', { pluginId: 'genara/gone' });
    expect(isError).toBeFalsy();
    expect(parseJsonOrToon(text)).toEqual([{ version: '1.0.0', published: '2026-09-01', yanked: true }]);
  });

  test('a plugin the registry does not know is answered as rejected, without asking for versions', async () => {
    const calls = stubPluginService({ status: 404, body: { code: 'ERR_PLUGIN_NOT_FOUND' } });
    const { isError, text } = await callTool('list_plugin_versions', { pluginId: 'genara/nothing' });
    expect(isError).toBe(true);
    expect(text.startsWith('rejected:')).toBe(true);
    expect(calls).toHaveLength(1);
  });

  test('a lookup answer without a usable pin is answered like an unknown plugin', async () => {
    stubPluginService({ status: 200, body: { artifactId: 'odd' } });
    const { isError } = await callTool('list_plugin_versions', { pluginId: 'genara/odd' });
    expect(isError).toBe(true);
  });

  test('the service code of a failing versions call reaches the caller as rejected', async () => {
    stubPluginService((path) =>
      LOOKUP(path) ? { status: 200, body: { artifactId: `${NS}/helm-chart` } } : { status: 404, body: { code: 'ERR_PLUGIN_NOT_FOUND' } },
    );
    const { isError, text } = await callTool('list_plugin_versions', { pluginId: 'genara/helm-chart' });
    expect(isError).toBe(true);
    expect(text.startsWith('rejected:')).toBe(true);
  });

  test('a deployment without a route to plugin-service does not register the two tools', async () => {
    const backend = { who: { apiBase: 'https://app.genara.io' }, request: async () => ({}) } as never;
    const registered: string[] = [];
    createServer(backend, undefined, registered);
    expect(registered).toContain('list_plugins');
    expect(registered).not.toContain('list_catalog_plugins');
    expect(registered).not.toContain('list_plugin_versions');
  });

  test('asking for the catalog without a route fails as 503 instead of crashing', async () => {
    const backend = { who: { apiBase: 'https://app.genara.io' }, request: async () => ({}) } as never;
    await expect(listCatalogPlugins(backend)).rejects.toMatchObject({ status: 503 });
    await expect(listPluginVersions(backend, 'genara/prisma')).rejects.toMatchObject({ status: 503 });
  });
});
