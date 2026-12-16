import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, parseJsonOrToon } from './support';
import { sessionBackend } from './support';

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

const EMPTY_CANVAS = { elements: {}, connectors: {}, version: 1 };

const palette = {
  endpoints: [{ id: 'ep-1', label: 'GET /a', serviceId: 's-1' }, { id: 'ep-2', label: 'GET /b', serviceId: 's-2' }],
  processes: [{ id: 'pr-1', label: 'job', serviceId: 's-2' }],
  events: [{ id: 'ev-1', label: 'done' }],
  databases: [{ id: 'db-1', label: 'shop' }],
  services: [{ id: 's-1', label: 'web-frontend' }],
  tools: [{ id: 't-git', label: 'gitlab' }],
  cronJobs: [{ id: 'cj-1', label: 'nightly' }],
};

const view = {
  id: 'wf-1',
  name: 'Login',
  description: 'browser to session',
  elements: [
    { id: 'el-1', type: 'endpoint', label: 'GET /a', refId: 'ep-1', position: { x: 0, y: 0 } },
    { id: 'el-2', type: 'event', label: 'done', refId: 'ev-1', eventType: 'end', position: { x: 1, y: 1 } },
    { id: 'el-3', type: 'endpoint', label: '', refId: 'ep-gone', missing: true, position: { x: 2, y: 2 } },
  ],
  connectors: [{ id: 'c-1', originId: 'el-1', destinationId: 'el-2' }],
};

type Call = { method: string; path: string; body?: Record<string, unknown> };

function stubProjectService(overrides: Record<string, { status: number; body: unknown }> = {}) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace('/api/project-service', '');
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = `${method} ${path}`;
    const answer =
      overrides[key] ??
      (key.endsWith('/palette')
        ? { status: 200, body: palette }
        : key.endsWith('/service-dependencies')
          ? { status: 200, body: [{ fromServiceId: 's-1', toServiceId: 's-2', workflows: [{ id: 'wf-1', name: 'Login' }] }] }
          : key.endsWith('/canvas') && method === 'GET'
            ? { status: 200, body: EMPTY_CANVAS }
            : key.endsWith('/canvas')
              ? { status: 200, body: { success: true, version: 2 } }
              : method === 'DELETE'
                ? { status: 200, body: { success: true } }
                : key === 'GET /p-1/workflows'
                  ? { status: 200, body: [view] }
                  : { status: 200, body: view });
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
  const body = (parsed.result?.content ?? []).map((block) => block.text).join('\n');
  return { isError: parsed.result?.isError === true, text: body };
}

const P = { projectId: 'p-1' };

// The canvas a PUT replaced the stored one with.
const drawn = (calls: Call[]) => {
  const put = calls.find((call) => call.method === 'PUT');
  return {
    elements: Object.values((put?.body?.elements ?? {}) as Record<string, unknown>) as Record<string, unknown>[],
    connectors: Object.values((put?.body?.connectors ?? {}) as Record<string, unknown>) as Record<string, unknown>[],
  };
};

describe('reading workflows', () => {
  test('list_workflows counts steps and arrows instead of listing them', async () => {
    stubProjectService();
    const { text } = await callTool('list_workflows', P);
    expect(parseJsonOrToon(text)).toEqual([
      { id: 'wf-1', name: 'Login', description: 'browser to session', steps: 3, arrows: 1 },
    ]);
  });

  test('get_workflow drops positions and keeps what the canvas labels', async () => {
    stubProjectService();
    const { text } = await callTool('get_workflow', { ...P, workflowId: 'wf-1' });
    expect(parseJsonOrToon(text)).toEqual({
      id: 'wf-1',
      name: 'Login',
      description: 'browser to session',
      elements: [
        { id: 'el-1', type: 'endpoint', label: 'GET /a', refId: 'ep-1' },
        { id: 'el-2', type: 'event', label: 'done', refId: 'ev-1', eventType: 'end' },
        { id: 'el-3', type: 'endpoint', label: '', refId: 'ep-gone', missing: true },
      ],
      connectors: [{ id: 'c-1', from: 'el-1', to: 'el-2' }],
    });
  });

  test('get_workflow names a cron job with its schedule and zone', async () => {
    const cron = { id: 'el-9', type: 'cronJob', label: 'purge', detail: '30 3 * * * · UTC', schedule: '30 3 * * *', timezone: 'UTC', position: { x: 0, y: 0 } };
    stubProjectService({ 'GET /p-1/workflows/wf-1': { status: 200, body: { ...view, elements: [cron], connectors: [] } } });
    const { text } = await callTool('get_workflow', { ...P, workflowId: 'wf-1' });
    expect(parseJsonOrToon(text).elements).toEqual([{ id: 'el-9', type: 'cronJob', label: 'purge', schedule: '30 3 * * *', timezone: 'UTC' }]);
  });

  test('a workflow without description and elements reads back compact', async () => {
    stubProjectService({
      'GET /p-1/workflows': { status: 200, body: [{ ...view, description: '', elements: [], connectors: [] }] },
    });
    const { text } = await callTool('list_workflows', P);
    expect(parseJsonOrToon(text)).toEqual([{ id: 'wf-1', name: 'Login', steps: 0, arrows: 0 }]);
  });

  test('list_service_dependencies passes the derived edges through', async () => {
    stubProjectService();
    const { text } = await callTool('list_service_dependencies', P);
    expect(parseJsonOrToon(text)[0]).toMatchObject({ fromServiceId: 's-1', toServiceId: 's-2' });
  });
});

describe('create_workflow', () => {
  test('creates, then chains the steps when no links are given and no actor calls an endpoint', async () => {
    const calls = stubProjectService();
    const { isError, text } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Login',
      steps: [
        { kind: 'endpoint', refId: 'ep-2' },
        { kind: 'endpoint', refId: 'ep-1' },
        { kind: 'event', refId: 'ev-1' },
      ] }]
    });

    expect(isError).toBe(false);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /p-1/workflows/palette',
      'POST /p-1/workflows',
      'GET /p-1/workflows/wf-1/canvas',
      'PUT /p-1/workflows/wf-1/canvas',
      'GET /p-1/workflows',
    ]);
    const [answer] = parseJsonOrToon(text).results;
    expect(parseJsonOrToon(text).note).toContain('No arrow reaches 2 endpoints GET /a, GET /b');
    expect(answer.elementIds).toHaveLength(3);
    expect(answer.connectorIds).toHaveLength(2);
    const { elements } = drawn(calls);
    expect(elements.find((element) => element.type === 'event')).toMatchObject({ eventType: 'start' });
  });

  test('explicit links replace the chain', async () => {
    const calls = stubProjectService();
    await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Fan',
      steps: [{ kind: 'endpoint', refId: 'ep-1' }, { kind: 'endpoint', refId: 'ep-2' }, { kind: 'process', refId: 'pr-1' }],
      links: [{ from: 0, to: 1 }] }]
    });
    expect(drawn(calls).connectors).toHaveLength(1);
  });

  test('refuses an arrow into a process of another service before anything is created', async () => {
    const calls = stubProjectService();
    const { isError, text } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Cross',
      steps: [{ kind: 'endpoint', refId: 'ep-1' }, { kind: 'process', refId: 'pr-1' }] }]
    });
    expect(isError).toBe(true);
    expect(JSON.parse(text).results[0].error).toContain('process of another service');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  test('without steps it only creates, and skips the palette', async () => {
    const calls = stubProjectService();
    const { text } = await callTool('create_workflow', { ...P, workflows: [{ name: 'Empty' }] });
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'Empty', id: 'wf-1', elementIds: [], connectorIds: [] }] });
    expect(calls.map((call) => call.method)).toEqual(['POST']);
  });

  test('draws a cron job step by id and checks it against the palette', async () => {
    const calls = stubProjectService();
    const { isError } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Nightly',
      steps: [{ kind: 'cronJob', refId: 'cj-1' }, { kind: 'process', refId: 'pr-1' }] }]
    });

    expect(isError).toBe(false);
    const { elements, connectors } = drawn(calls);
    expect(elements.find((element) => element.type === 'cronJob')).toMatchObject({ cronJobId: 'cj-1' });
    expect(connectors).toHaveLength(1);
  });

  test('an unknown cron job writes nothing', async () => {
    const calls = stubProjectService();
    const { isError } = await callTool('create_workflow', { ...P, workflows: [{ name: 'Bad', steps: [{ kind: 'cronJob', refId: 'cj-invented' }] }] });
    expect(isError).toBe(true);
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  });

  test('an unknown reference refuses before anything is created', async () => {
    const calls = stubProjectService();
    const { isError, text } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Bad',
      steps: [{ kind: 'endpoint', refId: 'ep-invented' }, { kind: 'process', refId: 'pr-1' }] }]
    });
    expect(isError).toBe(true);
    expect(JSON.parse(text).results[0].error).toContain('endpoint "ep-invented"');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  test('a whole service is a step, and an invented one is refused', async () => {
    stubProjectService();
    const refused = await callTool('create_workflow', { ...P, workflows: [{ name: 'Bad', steps: [{ kind: 'service', refId: 's-invented' }] }] });
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.text).results[0].error).toContain('service "s-invented"');

    const calls = stubProjectService();
    const { isError } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Public',
      steps: [{ kind: 'actor', name: 'World' }, { kind: 'service', refId: 's-1' }] }]
    });
    expect(isError).toBeFalsy();
    expect(calls.map((call) => call.method)).toContain('POST');
  });

  test('an external tool is a step, and an invented one is refused', async () => {
    stubProjectService();
    const refused = await callTool('create_workflow', { ...P, workflows: [{ name: 'Bad', steps: [{ kind: 'externalTool', refId: 't-invented' }] }] });
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.text).results[0].error).toContain('externalTool "t-invented"');

    const calls = stubProjectService();
    const { isError } = await callTool('create_workflow', {
      ...P,
      workflows: [{ name: 'Git',
      steps: [{ kind: 'actor', name: 'World' }, { kind: 'externalTool', refId: 't-git', endpointKey: 'api' }] }]
    });
    expect(isError).toBeFalsy();
    expect(calls.map((call) => call.method)).toContain('POST');
  });

  test('a project-service without the tools palette refuses every tool step', async () => {
    const older = { ...palette, tools: undefined };
    const calls = stubProjectService({ 'GET /p-1/workflows/palette': { status: 200, body: older } });
    const { isError, text } = await callTool('create_workflow', { ...P, workflows: [{ name: 'Old', steps: [{ kind: 'externalTool', refId: 't-git' }] }] });
    expect(isError).toBe(true);
    expect(JSON.parse(text).results[0].error).toContain('externalTool "t-git"');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  test('a project-service without the services palette refuses every service step', async () => {
    const older = { ...palette, services: undefined };
    const calls = stubProjectService({ 'GET /p-1/workflows/palette': { status: 200, body: older } });
    const { isError, text } = await callTool('create_workflow', { ...P, workflows: [{ name: 'Old', steps: [{ kind: 'service', refId: 's-1' }] }] });
    expect(isError).toBe(true);
    expect(JSON.parse(text).results[0].error).toContain('service "s-1"');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });
});

describe('changing a workflow', () => {
  test('add_workflow_steps merges a diff and reports skipped links', async () => {
    const calls = stubProjectService({
      'GET /p-1/workflows/wf-1/canvas': {
        status: 200,
        body: { elements: { 'el-1': { type: 'actor' } }, connectors: {}, version: 1 },
      },
    });

    const { text } = await callTool('add_workflow_steps', {
      ...P,
      workflowId: 'wf-1',
      steps: [{ kind: 'endpoint', refId: 'ep-2' }],
      links: [{ from: 'el-1', to: 0 }, { from: 0, to: 0 }],
    });

    expect(parseJsonOrToon(text)).toMatchObject({ workflowId: 'wf-1', skippedLinks: 1 });
    expect(parseJsonOrToon(text).note).toContain('No arrow reaches the database shop');
    expect(drawn(calls).connectors).toEqual([expect.objectContaining({ originId: 'el-1' })]);
  });

  test('add_workflow_steps answers without a note when everything is reached or the lists cannot be read', async () => {
    const reached = {
      ...view,
      elements: [
        { id: 'w', type: 'actor', label: 'World' },
        { id: 's', type: 'service', label: 'web-frontend', refId: 's-1' },
        { id: 'b', type: 'endpoint', label: 'GET /b', refId: 'ep-2' },
        { id: 'd', type: 'database', label: 'shop', refId: 'db-1' },
      ],
      connectors: [{ id: 'c-1', originId: 'w', destinationId: 's' }, { id: 'c-2', originId: 'w', destinationId: 'b' }, { id: 'c-3', originId: 's', destinationId: 'd' }],
    };
    stubProjectService({ 'GET /p-1/workflows': { status: 200, body: [reached] } });
    const quiet = await callTool('add_workflow_steps', { ...P, workflowId: 'wf-1', steps: [{ kind: 'actor', name: 'World' }] });
    expect(JSON.parse(quiet.text).note).toBeUndefined();

    stubProjectService({ 'GET /p-1/workflows': { status: 500, body: { message: 'down' } } });
    const unread = await callTool('add_workflow_steps', { ...P, workflowId: 'wf-1', steps: [{ kind: 'actor', name: 'World' }] });
    expect(unread.isError).toBe(false);
    expect(JSON.parse(unread.text).note).toBeUndefined();
  });

  test('arrows alone read the palette only for the owners of both ends', async () => {
    const calls = stubProjectService();
    const { isError, text } = await callTool('add_workflow_steps', {
      ...P,
      workflowId: 'wf-1',
      links: [{ from: 'nope', to: 'nada' }],
    });
    expect(isError).toBe(true);
    expect(text).toContain('rejected');
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /p-1/workflows/wf-1/canvas',
      'GET /p-1/workflows/palette',
    ]);
  });

  test('remove_workflow_elements writes the removal as a diff', async () => {
    const calls = stubProjectService();
    const { isError, text } = await callTool('remove_workflow_elements', {
      ...P,
      workflowId: 'wf-1',
      elementIds: ['el-1'],
      connectorIds: ['c-1'],
    });
    expect(isError).toBe(false);
    expect(calls.at(-1)?.method).toBe('PUT');
    expect(parseJsonOrToon(text)).toEqual({ workflowId: 'wf-1', elementIds: [], connectorIds: [] });
  });

  test('remove_workflow_elements reports what it removed, arrows taken along included', async () => {
    stubProjectService({
      'GET /p-1/workflows/wf-1/canvas': {
        status: 200,
        body: {
          elements: { 'el-1': { type: 'actor' }, 'el-2': { type: 'actor' } },
          connectors: { 'c-1': { originId: 'el-1', destinationId: 'el-2' } },
          version: 1,
        },
      },
    });

    const { text } = await callTool('remove_workflow_elements', { ...P, workflowId: 'wf-1', elementIds: ['el-1'] });

    expect(parseJsonOrToon(text)).toMatchObject({ removedElementIds: ['el-1'], removedConnectorIds: ['c-1'] });
  });

  test('update_workflow answers with id and name only', async () => {
    const calls = stubProjectService();
    const { text } = await callTool('update_workflow', { ...P, workflowId: 'wf-1', name: 'Login 2' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'wf-1', name: 'Login' });
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { name: 'Login 2' } });
  });

  test('delete_workflow deletes', async () => {
    const calls = stubProjectService();
    const { text } = await callTool('delete_workflow', { ...P, workflowId: 'wf-1' });
    expect(parseJsonOrToon(text)).toEqual({ success: true });
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/p-1/workflows/wf-1' });
  });

  test('reads the canvas again and applies the change once more when it changed in between', async () => {
    let puts = 0;
    const overrides: Record<string, { status: number; body: unknown }> = {};
    Object.defineProperty(overrides, 'PUT /p-1/workflows/wf-1/canvas', {
      enumerable: true,
      get: () => (++puts === 1 ? { status: 409, body: { code: 'ERR_WORKFLOW_CHANGED' } } : { status: 200, body: { success: true, version: 3 } }),
    });
    const calls = stubProjectService(overrides);

    const { isError } = await callTool('remove_workflow_elements', { ...P, workflowId: 'wf-1', elementIds: [] });

    expect(isError).toBeFalsy();
    const writes = calls.filter((call) => call.path.endsWith('/canvas'));
    expect(writes.map((call) => call.method)).toEqual(['GET', 'PUT', 'GET', 'PUT']);
    expect(writes[1]!.body).toMatchObject({ version: 1 });
  });

  test('a second conflict is reported, not retried forever', async () => {
    const calls = stubProjectService({ 'PUT /p-1/workflows/wf-1/canvas': { status: 409, body: { code: 'ERR_WORKFLOW_CHANGED' } } });

    const { isError, text } = await callTool('remove_workflow_elements', { ...P, workflowId: 'wf-1', elementIds: [] });

    expect(isError).toBe(true);
    expect(text).toStartWith('rejected');
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(2);
  });

  test('a refused canvas write surfaces as refused, not as a crash', async () => {
    stubProjectService({ 'PUT /p-1/workflows/wf-1/canvas': { status: 403, body: { message: 'no' } } });
    const { isError, text } = await callTool('remove_workflow_elements', { ...P, workflowId: 'wf-1', elementIds: [] });
    expect(isError).toBe(true);
    expect(text).toStartWith('refused');
  });
});

describe('layout_workflow', () => {
  test('re-places the stored steps and writes only positions', async () => {
    const calls = stubProjectService({
      'GET /p-1/workflows/wf-1/canvas': {
        status: 200,
        body: {
          elements: { a: { type: 'actor', position: { x: 900, y: 900 } }, b: { type: 'actor', position: { x: 900, y: 900 } } },
          connectors: { ab: { originId: 'a', destinationId: 'b' } },
          version: 1,
        },
      },
    });

    const { text } = await callTool('layout_workflow', { ...P, workflowId: 'wf-1' });

    expect(parseJsonOrToon(text)).toEqual({ workflowId: 'wf-1', laidOut: true });
    const put = calls.find((call) => call.method === 'PUT');
    const elements = put?.body?.elements as Record<string, { position: unknown }>;
    expect(elements.a?.position).toEqual({ x: 0, y: 0 });
    expect(elements.b?.position).toEqual({ x: 280, y: 0 });
  });
});

describe('event tools', () => {
  test('list_events returns id, name, description and payload type', async () => {
    const calls = stubProjectService({
      'GET /p-1/events': {
        status: 200,
        body: [
          {
            id: 'ev-1',
            projectId: 'p-1',
            name: 'OrderPlaced',
            description: null,
            payloadDataTypeId: 'dt-1',
            createdAt: '2026-10-02T00:00:00.000Z',
            updatedAt: '2026-10-02T00:00:00.000Z',
          },
        ],
      },
    });
    const { text } = await callTool('list_events', P);
    expect(parseJsonOrToon(text)).toEqual([
      { id: 'ev-1', name: 'OrderPlaced', description: null, payloadDataTypeId: 'dt-1' },
    ]);
    expect(calls[0]?.path).toBe('/p-1/events');
  });

  test('create_event posts name, description and payload type', async () => {
    const calls = stubProjectService({
      'GET /p-1/data-types': { status: 200, body: [] },
      'POST /p-1/events': { status: 201, body: { id: 'ev-2', name: 'user.deleted', payloadDataTypeId: 'dt-1' } },
    });
    const { text } = await callTool('create_event', {
      ...P,
      events: [{ name: 'user.deleted',
      description: 'An account is gone',
      payloadDataTypeId: 'dt-1' }]
    });
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'user.deleted', id: 'ev-2' }] });
    expect(calls.at(-1)?.body).toEqual({ name: 'user.deleted', description: 'An account is gone', payloadDataTypeId: 'dt-1' });
  });

  test('update_event sends only what changes', async () => {
    const calls = stubProjectService({
      'PATCH /p-1/events/ev-1': { status: 200, body: { id: 'ev-1', name: 'project.change', payloadDataTypeId: 'dt-1' } },
    });
    const { text } = await callTool('update_event', { ...P, eventId: 'ev-1', name: 'project.change' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'ev-1', name: 'project.change' });
    expect(calls[0]?.body).toEqual({ name: 'project.change' });
  });

  test('delete_event refuses while a workflow still holds it', async () => {
    const calls = stubProjectService({
      'GET /p-1/events/ev-1/can-delete': {
        status: 200,
        body: { canDelete: false, references: [{ type: 'workflow', label: 'Workflows', items: [{ id: 'wf-1', label: 'Konto löschen' }] }] },
      },
    });
    const { isError, text } = await callTool('delete_event', { ...P, eventId: 'ev-1' });
    expect(isError).toBe(true);
    expect(text).toContain('Workflows: Konto löschen');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  test('delete_event deletes when nothing holds it', async () => {
    const calls = stubProjectService({
      'GET /p-1/events/ev-1/can-delete': { status: 200, body: { canDelete: true, references: [] } },
    });
    const { isError } = await callTool('delete_event', { ...P, eventId: 'ev-1' });
    expect(isError).toBe(false);
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/p-1/events/ev-1' });
  });
});

describe('process tools', () => {
  const processes = 'GET /p-1/services/s-1/processes';

  test('list_processes returns id, name and description', async () => {
    const calls = stubProjectService({
      [processes]: { status: 200, body: [{ id: 'pr-1', name: 'Store identity', description: 'authdb', serviceId: 's-1' }] },
    });
    const { text } = await callTool('list_processes', { ...P, serviceId: 's-1' });
    expect(parseJsonOrToon(text)).toEqual([{ id: 'pr-1', name: 'Store identity', description: 'authdb' }]);
    expect(calls[0]?.path).toBe('/p-1/services/s-1/processes');
  });

  test('list_processes without serviceId lists the whole project with each owning service', async () => {
    const calls = stubProjectService({
      'GET /p-1/processes': {
        status: 200,
        body: [
          { id: 'pr-1', name: 'Store identity', description: 'authdb', serviceId: 's-1', projectId: 'p-1' },
          { id: 'pr-2', name: 'Store profile', description: 'userdb', serviceId: 's-2', projectId: 'p-1' },
        ],
      },
    });
    const { text } = await callTool('list_processes', P);
    expect(parseJsonOrToon(text)).toEqual([
      { id: 'pr-1', name: 'Store identity', description: 'authdb', serviceId: 's-1' },
      { id: 'pr-2', name: 'Store profile', description: 'userdb', serviceId: 's-2' },
    ]);
    expect(calls[0]?.path).toBe('/p-1/processes');
  });

  test('create_process posts name and description', async () => {
    const calls = stubProjectService({
      'GET /p-1/services': { status: 200, body: [] },
      'POST /p-1/services/s-1/processes': { status: 201, body: { id: 'pr-2', name: 'Store identity', description: 'x' } },
    });
    const { text } = await callTool('create_process', { ...P, processes: [{ serviceId: 's-1', name: 'Store identity', description: 'x' }] });
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'Store identity', id: 'pr-2' }] });
    expect(calls.at(-1)?.body).toEqual({ name: 'Store identity', description: 'x' });
  });

  test('update_process sends only what changes', async () => {
    const calls = stubProjectService({
      'PATCH /p-1/services/s-1/processes/pr-1': { status: 200, body: { id: 'pr-1', name: 'Renamed', description: 'x' } },
    });
    const { text } = await callTool('update_process', { ...P, serviceId: 's-1', processId: 'pr-1', name: 'Renamed' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'pr-1', name: 'Renamed' });
    expect(calls[0]?.body).toEqual({ name: 'Renamed' });
  });

  test('delete_process checks references first and names what holds it', async () => {
    const calls = stubProjectService({
      'GET /p-1/services/s-1/processes/pr-1/can-delete': {
        status: 200,
        body: { canDelete: false, references: [{ type: 'workflow', label: 'Workflows', items: [{ id: 'wf-1', label: 'Registrieren' }] }] },
      },
    });
    const { isError, text } = await callTool('delete_process', { ...P, serviceId: 's-1', processId: 'pr-1' });
    expect(isError).toBe(true);
    expect(text).toContain('Workflows: Registrieren');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  test('delete_process deletes when nothing holds it', async () => {
    const calls = stubProjectService({
      'GET /p-1/services/s-1/processes/pr-1/can-delete': { status: 200, body: { canDelete: true, references: [] } },
    });
    const { isError } = await callTool('delete_process', { ...P, serviceId: 's-1', processId: 'pr-1' });
    expect(isError).toBe(false);
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/p-1/services/s-1/processes/pr-1' });
  });
});

describe('job tools', () => {
  test('list_cron_jobs leaves out an empty description', async () => {
    stubProjectService({
      'GET /p-1/cron-jobs': { status: 200, body: [{ id: 'j-1', name: 'janitor', description: null, schedule: '0 3 * * *', timezone: 'UTC' }, { id: 'j-2', name: 'mailer', description: 'Sends digests', schedule: '0 8 * * 1', timezone: 'Europe/Berlin' }] },
    });
    const { text } = await callTool('list_cron_jobs', P);
    expect(parseJsonOrToon(text)).toEqual([{ id: 'j-1', name: 'janitor', schedule: '0 3 * * *', timezone: 'UTC' }, { id: 'j-2', name: 'mailer', schedule: '0 8 * * 1', timezone: 'Europe/Berlin', description: 'Sends digests' }]);
  });

  test('create_cron_job, update_cron_job and delete_cron_job route by cron job id', async () => {
    const calls = stubProjectService({
      'POST /p-1/cron-jobs': { status: 201, body: { id: 'j-1', name: 'janitor' } },
      'PATCH /p-1/cron-jobs/j-1': { status: 200, body: { id: 'j-1', name: 'sweeper' } },
      'GET /p-1/cron-jobs/j-1/can-delete': { status: 200, body: { canDelete: true, references: [] } },
    });
    expect(parseJsonOrToon((await callTool('create_cron_job', { ...P, cronJobs: [{ name: 'janitor', schedule: '0 3 * * *' }] })).text).results).toEqual([{ name: 'janitor', id: 'j-1' }]);
    expect(parseJsonOrToon((await callTool('update_cron_job', { ...P, cronJobId: 'j-1', name: 'sweeper' })).text)).toEqual({ id: 'j-1', name: 'sweeper' });
    expect((await callTool('delete_cron_job', { ...P, cronJobId: 'j-1' })).isError).toBe(false);
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/p-1/cron-jobs/j-1' });
  });

  test('a process goes under its service, and the project list names each service', async () => {
    const calls = stubProjectService({
      'GET /p-1/services': { status: 200, body: [] },
      'POST /p-1/services/s-1/processes': { status: 201, body: { id: 'pr-9', name: 'Purge', description: '' } },
      'GET /p-1/services/s-1/processes': { status: 200, body: [{ id: 'pr-9', name: 'Purge', description: '' }] },
      'GET /p-1/processes': {
        status: 200,
        body: [
          { id: 'pr-1', name: 'Store', description: '', serviceId: 's-1' },
          { id: 'pr-9', name: 'Purge', description: '', serviceId: 's-2' },
        ],
      },
    });
    await callTool('create_process', { ...P, processes: [{ serviceId: 's-1', name: 'Purge', description: '' }] });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/p-1/services/s-1/processes' });
    expect(parseJsonOrToon((await callTool('list_processes', { ...P, serviceId: 's-1' })).text)).toEqual([{ id: 'pr-9', name: 'Purge', description: '' }]);
    expect(parseJsonOrToon((await callTool('list_processes', P)).text)).toEqual([
      { id: 'pr-1', name: 'Store', description: '', serviceId: 's-1' },
      { id: 'pr-9', name: 'Purge', description: '', serviceId: 's-2' },
    ]);
  });

  test('a process needs its service; without one nothing is written', async () => {
    const calls = stubProjectService();
    const none = await callTool('create_process', { ...P, processes: [{ name: 'x', description: '' }] });
    expect(none.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
