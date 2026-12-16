import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, SERVER_INSTRUCTIONS, parseJsonOrToon } from './support';
import { sessionBackend } from './support';

const credentials = {
  apiBase: 'https://app.genara.io',
  sessionId: 'test-session',
  userId: 'user-1',
  email: 'someone@example.com',
};

const handler = createMcpHandler(() => createServer(sessionBackend(credentials)));

type JsonRpcResult = { result?: Record<string, unknown>; error?: { message: string } };

// The handler answers as an SSE stream; the test only needs the one data frame in it.
async function rpc(method: string, params?: unknown): Promise<JsonRpcResult> {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const body = await response.text();
  const frame = body.split('\n').find((line) => line.startsWith('data:'));
  return JSON.parse(frame ? frame.slice(5) : body) as JsonRpcResult;
}

const callTool = async (name: string, args: Record<string, unknown>) => {
  const { result } = await rpc('tools/call', { name, arguments: args });
  const content = (result?.content ?? []) as { text: string }[];
  return { text: content.map((block) => block.text).join('\n'), isError: result?.isError === true };
};

type Route = { body: unknown; status?: number };

const realFetch = globalThis.fetch;

// Routes keyed by "METHOD path-suffix"; anything unrouted fails the test loudly.
function mockApi(routes: Record<string, Route>): { calls: string[] } {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const key = Object.keys(routes).find((candidate) => {
      const [routeMethod, suffix] = candidate.split(' ', 2);
      return routeMethod === method && url.endsWith(suffix ?? '');
    });
    calls.push(`${method} ${new URL(url).pathname}`);
    if (!key) return new Response(JSON.stringify({ message: `unrouted ${method} ${url}` }), { status: 500 });
    const route = routes[key]!;
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { calls };
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('createServer', () => {
  test('builds without touching the network', () => {
    expect(createServer(sessionBackend(credentials))).toBeDefined();
  });

  test('tells a connecting client how to use the tools', async () => {
    const { result } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    });
    expect(result?.instructions).toBe(SERVER_INSTRUCTIONS);
    expect(String(result?.instructions)).toContain('check_references');
  });

  test('exposes the read tools and the write tools, and marks them', async () => {
    const { result } = await rpc('tools/list');
    const tools = (result?.tools ?? []) as {
      name: string;
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
    }[];
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    for (const name of [
      'update_project',
      'create_service',
      'update_service',
      'delete_service',
      'create_data_type',
      'update_data_type',
      'delete_data_type',
      'list_tables',
      'list_table_design_hints',
      'create_table',
      'replace_table',
      'delete_table',
      'list_enums',
      'create_enum',
      'update_enum',
      'delete_enum',
      'create_rule_set',
      'update_rule_set',
      'delete_rule_set',
      'create_endpoint',
      'update_endpoint',
      'delete_endpoint',
      'check_references',
      'list_field_types',
      'list_environment_variables',
      'create_environment_variable',
      'update_environment_variable',
      'delete_environment_variable',
      'list_workflows',
      'get_workflow',
      'list_service_dependencies',
      'create_workflow',
      'add_workflow_steps',
      'remove_workflow_elements',
      'update_workflow',
      'delete_workflow',
      'layout_workflow',
      'list_events',
      'create_event',
      'update_event',
      'delete_event',
      'list_processes',
      'create_process',
      'update_process',
      'delete_process',
      'list_cron_jobs',
      'create_cron_job',
      'update_cron_job',
      'delete_cron_job',
      'list_plugins',
      'update_plugin',
      'remove_plugin',
      'export_project',
      'get_export',
    ]) {
      expect(byName.has(name)).toBe(true);
    }
    // Removing steps drops the arrows touching them too.
    expect(byName.get('remove_workflow_elements')?.annotations?.destructiveHint).toBe(true);
    expect(byName.get('add_workflow_steps')?.annotations?.destructiveHint).toBe(false);

    expect(byName.get('list_data_types')?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get('delete_data_type')?.annotations?.destructiveHint).toBe(true);
    // `fields` replaces the whole list, so an update can drop data too.
    expect(byName.get('update_data_type')?.annotations?.destructiveHint).toBe(true);
    expect(byName.get('create_service')?.annotations?.destructiveHint).toBe(false);
    expect(byName.get('delete_event')?.annotations?.destructiveHint).toBe(true);
    // serviceIds/overrides replace the stored assignments wholesale.
    expect(byName.get('update_environment_variable')?.annotations?.destructiveHint).toBe(true);
    expect(byName.has('list_environment_variable_keys')).toBe(false);
  });

  test('create_data_type posts the payload and returns the created type', async () => {
    mockApi({ 'POST /data-types': { body: { id: 'dt-1', name: 'Track' }, status: 201 } });

    const { text, isError } = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Track',
      fields: [{ name: 'title', type: 'STRING', isRequired: true, isArray: false }] }]
    });

    expect(isError).toBe(false);
    expect(text).toContain('dt-1');
  });

  test('create_data_type passes field constraints through, and refuses a malformed one', async () => {
    let sent: unknown;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ id: 'dt-1', name: 'Track' }), { status: 201 });
    }) as typeof fetch;

    const constraints = { minLength: 2, maxLength: 40, format: 'ipv4', startsWith: '10.' };
    const ok = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Track',
      fields: [{ name: 'title', type: 'STRING', isRequired: true, isArray: false, constraints }] }]
    });
    expect(ok.isError).toBe(false);
    expect((sent as { fields: { constraints: unknown }[] }).fields[0]!.constraints).toEqual(constraints);

    const bad = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Track',
      fields: [{ name: 'title', type: 'STRING', isRequired: true, isArray: false, constraints: { format: 'ip' } }] }]
    });
    expect(bad.isError).toBe(true);
  });

  test('create_data_type and create_table pass an enum reference through', async () => {
    const sent: unknown[] = [];
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response('[]', { status: 200 });
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: 'x-1', name: 'x', columns: [] }), { status: 201 });
    }) as typeof fetch;

    await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Activity',
      fields: [{ name: 'kind', type: 'STRING', isRequired: true, isArray: false, enumId: 'e-kind', enumValues: ['login'] }] }]
    });
    await callTool('create_table', {
      projectId: 'p-1',
      tables: [{ databaseId: 'd-1',
      name: 'activity',
      columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind', enumValues: ['login'] }] }]
    });
    expect((sent[0] as { fields: Record<string, unknown>[] }).fields[0]).toMatchObject({ enumId: 'e-kind', enumValues: ['login'] });
    expect((sent[1] as { columns: Record<string, unknown>[] }).columns[1]).toMatchObject({ enumId: 'e-kind', enumValues: ['login'] });
  });

  test('create_table and replace_table pass descriptions through, and replace_table sends only what was given', async () => {
    const sent: { method: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response('[]', { status: 200 });
      sent.push({ method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: 't-1', name: 'orders', columns: [] }), { status: 200 });
    }) as typeof fetch;

    await callTool('create_table', {
      projectId: 'p-1',
      tables: [{ databaseId: 'd-1',
      name: 'orders',
      description: 'Customer orders',
      columns: [{ name: 'id', type: 'uuid', primaryKey: true, description: 'Row key' }] }]
    });
    await callTool('replace_table', { projectId: 'p-1', tableId: 't-1', name: 'orders_v2' });
    await callTool('replace_table', { projectId: 'p-1', tableId: 't-1', description: null });

    expect(sent[0]!.body).toMatchObject({ description: 'Customer orders', columns: [{ description: 'Row key' }] });
    expect(sent[1]!.method).toBe('PUT');
    expect(sent[1]!.body).toEqual({ name: 'orders_v2' });
    expect(sent[2]!.body).toEqual({ description: null });

    await callTool('replace_table', { projectId: 'p-1', tableId: 't-1', columns: [{ id: 'c-1', name: 'id', type: 'uuid', description: null }] });
    expect(sent[3]!.body).toEqual({ columns: [{ id: 'c-1', name: 'id', type: 'uuid', description: null }] });
  });

  test('create_table and replace_table keep a given column id, keep the stored id of a named column, generate one for a new column, and pass foreign keys and indexes by id', async () => {
    const sent: { body: { columns: { id: string }[]; foreignKeys: unknown; indexes: unknown } }[] = [];
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify([{ id: 't-1', name: 'orders', columns: [{ id: 'c-note', name: 'note', type: 'text' }], foreignKeys: [], indexes: [] }]), { status: 200 });
      sent.push({ body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: 't-1', name: 'orders', columns: [] }), { status: 200 });
    }) as typeof fetch;
    const foreignKeys = [{ columnIds: ['c-user'], targetTableId: 't-2', targetColumnIds: ['c-pk'] }];
    const indexes = [{ unique: false, columns: [{ columnId: 'c-user', direction: 'asc' as const }] }];

    await callTool('create_table', {
      projectId: 'p-1',
      tables: [{ databaseId: 'd-1',
      name: 'orders',
      columns: [{ id: 'c-user', name: 'user_id', type: 'uuid' }, { name: 'note', type: 'text' }],
      foreignKeys,
      indexes }]
    });
    await callTool('replace_table', { projectId: 'p-1', tableId: 't-1', columns: [{ name: 'note', type: 'text' }], foreignKeys, indexes });

    expect(sent[0]!.body.columns[0]!.id).toBe('c-user');
    // Matches a UUID: 8-4-4-4-12 hex digits.
    expect(sent[0]!.body.columns[1]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(sent[0]!.body.foreignKeys).toEqual(foreignKeys);
    expect(sent[0]!.body.indexes).toEqual(indexes);
    expect(sent[1]!.body.columns[0]!.id).toBe('c-note');
    expect(sent[1]!.body.foreignKeys).toEqual(foreignKeys);
  });

  test('create_table rejects a column id with characters outside letters, digits, - and _', async () => {
    const bad = await callTool('create_table', { projectId: 'p-1', tables: [{ databaseId: 'd-1', name: 'o', columns: [{ id: 'a b', name: 'x', type: 'text' }] }] });
    expect(bad.isError).toBe(true);
  });

  test('create_data_type and update_data_type pass baseTypeIds through in order', async () => {
    const sent: { method: string; url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      sent.push({ method: init?.method ?? 'GET', url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: 'dt-1', name: 'Track' }), { status: 200 });
    }) as typeof fetch;

    const created = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Track',
      baseTypeIds: ['dt-base', 'dt-audit'] }]
    });
    const updated = await callTool('update_data_type', {
      projectId: 'p-1',
      dataTypeId: 'dt-1',
      baseTypeIds: [],
    });

    expect(created.isError).toBe(false);
    expect(updated.isError).toBe(false);
    expect(sent[0]!.method).toBe('POST');
    expect((sent[0]!.body as { baseTypeIds: string[] }).baseTypeIds).toEqual(['dt-base', 'dt-audit']);
    expect(sent[1]!.method).toBe('PATCH');
    expect(sent[1]!.url).toEndWith('/data-types/dt-1');
    expect((sent[1]!.body as { baseTypeIds: string[] }).baseTypeIds).toEqual([]);
  });

  test('update_external_tool patches the tool and sends only what changes, null clearing the description', async () => {
    const sent: { method: string; url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      sent.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify({ id: 't-1', name: 'gitlab' }), { status: 200 });
    }) as typeof fetch;

    const renamed = await callTool('update_external_tool', { projectId: 'p-1', id: 't-1', name: 'gitlab' });
    const cleared = await callTool('update_external_tool', { projectId: 'p-1', id: 't-1', description: null });

    expect([renamed.isError, cleared.isError]).toEqual([false, false]);
    expect(parseJsonOrToon(renamed.text)).toEqual({ id: 't-1', name: 'gitlab' });
    expect(sent.map((call) => [call.method, call.url.replace(/^.*\/project-service\//, ''), call.body])).toEqual([
      ['PATCH', 'p-1/external-tools/t-1', { name: 'gitlab' }],
      ['PATCH', 'p-1/external-tools/t-1', { description: null }],
    ]);
  });

  test('rule set tools reach the rule-set routes, and data type fields carry their set', async () => {
    const sent: { method: string; url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === 'GET') return new Response('[]', { status: 200 });
      sent.push({ method: init!.method!, url, body: init!.body ? JSON.parse(String(init!.body)) : undefined });
      if (init!.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ id: 'rs-1', name: 'Email address', usedBy: [] }), { status: 200 });
    }) as typeof fetch;

    const constraints = { format: 'email', maxLength: 255 };
    const created = await callTool('create_rule_set', { projectId: 'p-1', ruleSets: [{ name: 'Email address', fieldType: 'STRING', constraints, suggestFor: ['email'] }] });
    const updated = await callTool('update_rule_set', { projectId: 'p-1', ruleSetId: 'rs-1', constraints: { maxLength: 200 } });
    const deleted = await callTool('delete_rule_set', { projectId: 'p-1', ruleSetId: 'rs-1' });
    const typed = await callTool('update_data_type', {
      projectId: 'p-1',
      dataTypeId: 'dt-1',
      fields: [{ name: 'email', type: 'STRING', isRequired: true, isArray: false, ruleSetId: 'rs-1' }, { name: 'alt', type: 'STRING', isRequired: false, isNullable: true, isArray: false, ruleSetId: null }],
    });

    expect([created, updated, deleted, typed].map((result) => result.isError)).toEqual([false, false, false, false]);
    expect(parseJsonOrToon(created.text)).toEqual({ created: 1, failed: 0, results: [{ name: 'Email address', id: 'rs-1' }] });
    expect(parseJsonOrToon(deleted.text)).toEqual({ deleted: 'rs-1' });
    expect(sent.map((call) => `${call.method} ${new URL(call.url).pathname.replace(/^.*\/p-1/, '')}`)).toEqual([
      'POST /rule-sets',
      'PATCH /rule-sets/rs-1',
      'DELETE /rule-sets/rs-1',
      'PATCH /data-types/dt-1',
    ]);
    expect(sent[0]!.body).toEqual({ name: 'Email address', fieldType: 'STRING', constraints, suggestFor: ['email'] });
    expect(sent[1]!.body).toEqual({ constraints: { maxLength: 200 } });
    expect((sent[3]!.body as { fields: { ruleSetId: unknown }[] }).fields.map((field) => field.ruleSetId)).toEqual(['rs-1', null]);
    expect((sent[3]!.body as { fields: { isNullable?: boolean }[] }).fields.map((field) => field.isNullable)).toEqual([undefined, true]);
  });

  test('delete_rule_set reports a refusal of the service', async () => {
    mockApi({ 'DELETE /rule-sets/rs-9': { body: { code: 'ERR_RULE_SET_NOT_FOUND' }, status: 404 } });
    const { isError } = await callTool('delete_rule_set', { projectId: 'p-1', ruleSetId: 'rs-9' });
    expect(isError).toBe(true);
  });

  test('list_data_types names the rule set a field follows', async () => {
    mockApi({
      'GET /data-types': {
        body: [{ id: 'dt-1', name: 'User', fields: [
          { name: 'email', dataTypeId: 'STRING', isPredefinedDataType: true, isRequired: true, isArray: false, ruleSetId: 'rs-1' },
          { name: 'age', dataTypeId: 'INTEGER', isPredefinedDataType: true, isRequired: false, isNullable: true, isArray: false, ruleSetId: null },
        ] }],
      },
    });

    const { text } = await callTool('list_data_types', { projectId: 'p-1' });
    const [user] = parseJsonOrToon(text) as { fields: Record<string, unknown>[] }[];
    expect(user!.fields[0]).toMatchObject({ name: 'email', ruleSetId: 'rs-1' });
    expect(user!.fields[0]).not.toHaveProperty('isNullable');
    expect(user!.fields[1]).not.toHaveProperty('ruleSetId');
    expect(user!.fields[1]).toMatchObject({ name: 'age', isNullable: true });
  });

  test('create_data_type refuses more than 20 bases without calling the service', async () => {
    const { calls } = mockApi({});

    const { isError } = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Track',
      baseTypeIds: Array.from({ length: 21 }, (_, index) => `dt-${index}`) }]
    });

    expect(isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test('a rejected write comes back as the service\'s own reason', async () => {
    mockApi({
      'POST /data-types': { body: { message: 'DATA_TYPE_NAME_INVALID_IDENTIFIER' }, status: 400 },
    });

    const { text, isError } = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'not valid' }]
    });

    expect(isError).toBe(true);
    expect(JSON.parse(text)).toEqual({ created: 0, failed: 1, results: [{ name: 'not valid', error: 'DATA_TYPE_NAME_INVALID_IDENTIFIER' }] });
  });

  test('delete_data_type refuses a referenced type and never sends the DELETE', async () => {
    const { calls } = mockApi({
      'GET /can-delete': {
        body: {
          canDelete: false,
          references: [{ type: 'field', label: 'Fields', items: [{ id: 'f-1', label: 'Album.track' }] }],
        },
      },
    });

    const { text, isError } = await callTool('delete_data_type', {
      projectId: 'p-1',
      dataTypeId: 'dt-1',
    });

    expect(isError).toBe(true);
    expect(text).toContain('Album.track');
    expect(text).toContain('nothing was deleted');
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false);
  });

  test('delete_service with cascade reads the plan hash from the check and sends it with the DELETE', async () => {
    const plan = 'cd'.repeat(32);
    const { calls } = mockApi({
      'GET /can-delete': { body: { canDelete: false, planHash: plan, references: [] } },
      [`DELETE /s-1?cascade=true&plan=${plan}`]: { body: { success: true } },
    });

    const { isError } = await callTool('delete_service', { projectId: 'p-1', serviceId: 's-1', cascade: true });

    expect(isError).toBe(false);
    expect(calls).toEqual(['GET /api/project-service/p-1/services/s-1/can-delete', 'DELETE /api/project-service/p-1/services/s-1']);
  });

  test('delete_service without cascade still refuses a referenced service and never sends the DELETE', async () => {
    const { calls } = mockApi({
      'GET /can-delete': {
        body: { canDelete: false, references: [{ type: 'endpoint', label: 'Endpoints', items: [{ id: 'e-1', label: 'GET /x' }] }] },
      },
    });

    const { text, isError } = await callTool('delete_service', { projectId: 'p-1', serviceId: 's-1' });

    expect(isError).toBe(true);
    expect(text).toContain('nothing was deleted');
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false);
  });

  test('delete_data_type deletes once the check comes back clean', async () => {
    const { calls } = mockApi({
      'GET /can-delete': { body: { canDelete: true, references: [] } },
      'DELETE /dt-1': { body: { success: true } },
    });

    const { isError } = await callTool('delete_data_type', {
      projectId: 'p-1',
      dataTypeId: 'dt-1',
    });

    expect(isError).toBe(false);
    expect(calls).toEqual([
      'GET /api/project-service/p-1/data-types/dt-1/can-delete',
      'DELETE /api/project-service/p-1/data-types/dt-1',
    ]);
  });

  test('a 403 stays a refusal, not a rejection', async () => {
    mockApi({ 'GET /data-types': { body: { message: 'nope' }, status: 403 } });

    const { text, isError } = await callTool('list_data_types', { projectId: 'p-1' });

    expect(isError).toBe(true);
    expect(text).toBe('refused: the signed-in user may not do this');
  });

  test('check_references asks for the serviceId an endpoint check needs', async () => {
    const { text, isError } = await callTool('check_references', {
      projectId: 'p-1',
      kind: 'endpoint',
      id: 'e-1',
    });

    expect(isError).toBe(true);
    expect(text).toContain('needs serviceId');
  });

  test('check_references asks the endpoint route when the serviceId is there', async () => {
    const { calls } = mockApi({
      'GET /endpoints/e-1/can-delete': { body: { canDelete: true, references: [] } },
    });

    const { isError } = await callTool('check_references', {
      projectId: 'p-1',
      kind: 'endpoint',
      id: 'e-1',
      serviceId: 's-1',
    });

    expect(isError).toBe(false);
    expect(calls).toEqual(['GET /api/project-service/p-1/services/s-1/endpoints/e-1/can-delete']);
  });

  test('an error that is not an API refusal is not dressed up as one', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    const { result, error } = await rpc('tools/call', {
      name: 'list_data_types',
      arguments: { projectId: 'p-1' },
    });
    const text = JSON.stringify(result ?? error);

    expect(text).toContain('fetch failed');
    expect(text).not.toContain('rejected:');
  });
  test('a written value never comes back out of the server', async () => {
    mockApi({
      'POST /variables': {
        body: {
          id: 'v-1',
          key: 'DATABASE_URL',
          value: 'postgres://user:secret@db:5432/app',
          kind: 'plaintext',
          masked: true,
          appliesToFutureServices: true,
          serviceIds: ['svc-1'],
          overrides: { 'svc-1': 'postgres://user:other-secret@db:5432/app' },
        },
        status: 201,
      },
    });

    const { text, isError } = await callTool('create_environment_variable', {
      projectId: 'p-1',
      variables: [{ key: 'DATABASE_URL',
      value: 'postgres://user:secret@db:5432/app',
      kind: 'plaintext',
      masked: true }]
    });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'DATABASE_URL', id: 'v-1' }] });
  });

  test('create_environment_variable sends a secret without a value', async () => {
    const { calls } = mockApi({
      'POST /variables': {
        body: { id: 'v-2', key: 'STRIPE_KEY', value: null, kind: 'secret', masked: false, serviceIds: ['svc-1'], overrides: {} },
        status: 201,
      },
    });

    const { text, isError } = await callTool('create_environment_variable', {
      projectId: 'p-1',
      variables: [{ key: 'STRIPE_KEY',
      kind: 'secret',
      serviceIds: ['svc-1'] }]
    });

    expect(isError).toBe(false);
    expect(calls).toEqual(['GET /api/project-service/p-1/services', 'POST /api/project-service/p-1/variables']);
    expect(parseJsonOrToon(text).results).toEqual([{ name: 'STRIPE_KEY', id: 'v-2' }]);
  });

  test('create_environment_variable sends a file with its file name', async () => {
    const { calls } = mockApi({
      'POST /variables': {
        body: { id: 'v-3', key: 'GITHUB_APP_PRIVATE_KEY_PATH', value: null, kind: 'file', fileName: 'private_key', masked: false, serviceIds: ['svc-1'], overrides: {} },
        status: 201,
      },
    });

    const { text, isError } = await callTool('create_environment_variable', {
      projectId: 'p-1',
      variables: [{ key: 'GITHUB_APP_PRIVATE_KEY_PATH',
      kind: 'file',
      fileName: 'private_key',
      serviceIds: ['svc-1'] }]
    });

    expect(isError).toBe(false);
    expect(calls).toEqual(['GET /api/project-service/p-1/services', 'POST /api/project-service/p-1/variables']);
    expect(parseJsonOrToon(text).results).toEqual([{ name: 'GITHUB_APP_PRIVATE_KEY_PATH', id: 'v-3' }]);
  });

  test('a value sent with a secret is refused by project-service and surfaces as an error', async () => {
    mockApi({
      'POST /variables': { body: { code: 'ERR_ENV_VAR_SECRET_HAS_VALUE' }, status: 400 },
    });

    const { isError } = await callTool('create_environment_variable', {
      projectId: 'p-1',
      variables: [{ key: 'STRIPE_KEY',
      kind: 'secret',
      value: 'sk_live_x' }]
    });

    expect(isError).toBe(true);
  });

  test('list_environment_variables strips values and keeps the ids', async () => {
    mockApi({
      'GET /variables': {
        body: [
          { id: 'v-1', key: 'API_KEY', value: 'super-secret', kind: 'plaintext', masked: true, serviceIds: [] },
          { id: 'v-2', key: 'LOG_LEVEL', value: null, kind: 'plaintext', serviceIds: [] },
        ],
      },
    });

    const { text } = await callTool('list_environment_variables', { projectId: 'p-1' });

    expect(text).not.toContain('super-secret');
    expect(text).toContain('v-1');
    expect(text).toContain('"hasProjectDefault":false');
  });

  test('delete_environment_variable sends the DELETE without a reference check', async () => {
    const { calls } = mockApi({ 'DELETE /v-1': { body: { success: true } } });

    const { isError } = await callTool('delete_environment_variable', {
      projectId: 'p-1',
      variableId: 'v-1',
    });

    expect(isError).toBe(false);
    expect(calls).toEqual(['DELETE /api/project-service/p-1/variables/v-1']);
  });
});

describe('short tool descriptions', () => {
  test('update_plugin is short and help hands out the full text', async () => {
    const { result } = await rpc('tools/list');
    const tools = (result?.tools ?? []) as { name: string; description: string; inputSchema: Record<string, unknown> }[];
    const plugin = tools.find((tool) => tool.name === 'update_plugin')!;
    expect(plugin.description.length).toBeLessThan(700);
    expect(plugin.inputSchema.$schema).toBeUndefined();
    const topics = parseJsonOrToon((await callTool('help', {})).text) as { topics: string[] };
    expect(topics.topics).toContain('update_plugin');
    const full = parseJsonOrToon((await callTool('help', { topic: 'update_plugin' })).text) as { text: string };
    expect(full.text.length).toBeGreaterThan(plugin.description.length);
    const unknown = parseJsonOrToon((await callTool('help', { topic: 'no_such_tool' })).text) as { text: string | null };
    expect(unknown.text).toBeNull();
  });
});

describe('endpoint paths', () => {
  test('a curly-brace parameter is refused before it reaches the service', async () => {
    const { text } = await callTool('create_endpoint', {
      projectId: 'p-1',
      endpoints: [{ serviceId: 's-1',
      name: 'Get Stream Manifest',
      path: '/{id}/manifest' }]
    });

    expect(text).toContain(':name');
    expect(text).toContain('/:id/manifest');
  });

  test('a parameter glued to a literal is refused too', async () => {
    const { text } = await callTool('create_endpoint', {
      projectId: 'p-1',
      endpoints: [{ serviceId: 's-1',
      name: 'glued',
      path: '/api:id' }]
    });

    expect(text).toContain('own segment');
  });

  test('the colon form passes and is sent on', async () => {
    const { calls } = mockApi({ 'POST /endpoints': { body: { id: 'e-1' }, status: 201 } });

    const { isError } = await callTool('create_endpoint', {
      projectId: 'p-1',
      endpoints: [{ serviceId: 's-1',
      name: 'Get Stream Manifest',
      path: '/:id/manifest' }]
    });

    expect(isError).toBe(false);
    expect(calls.some((call) => call.startsWith('POST'))).toBe(true);
  });
});

describe('a response with a predefined type', () => {
  test('is sent on with its flag, as a list too', async () => {
    mockApi({ 'POST /endpoints': { body: { id: 'e-1' }, status: 201 } });
    const inner = globalThis.fetch;
    let sent: { responseDataTypes?: unknown } = {};
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') sent = JSON.parse(String(init.body)) as typeof sent;
      return inner(input, init);
    }) as typeof fetch;

    const { isError } = await callTool('create_endpoint', {
      projectId: 'p-1',
      endpoints: [{ serviceId: 's-1',
      name: 'names',
      path: '/names',
      responseDataTypes: [{ dataTypeId: 'STRING', isPredefinedDataType: true, httpStatusCode: 200, isArray: true }] }]
    });

    expect(isError).toBe(false);
    expect(sent.responseDataTypes).toEqual([{ dataTypeId: 'STRING', isPredefinedDataType: true, httpStatusCode: 200, isArray: true }]);
  });
});

describe('get_project without GET /:projectId', () => {
  // project-service's actor allowlist matches the path, not the method, and PATCH/DELETE share
  // `/:projectId` — so mcp-server must never call it. Reading from the list is the whole point.
  test('reads from the project list and never touches /:projectId', async () => {
    const { calls } = mockApi({
      'GET /?page=1&limit=100': {
        body: {
          data: [
            { id: 'p-1', name: 'Netflix', slug: 'netflix', description: 'streaming', architecture: 'microservices' },
            { id: 'p-2', name: 'Other', slug: 'other' },
          ],
          total: 2,
        },
      },
    });

    const { text, isError } = await callTool('get_project', { projectId: 'p-1' });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toMatchObject({ id: 'p-1', name: 'Netflix', architecture: 'microservices' });
    expect(calls).toEqual(['GET /api/project-service/']);
    expect(calls.some((call) => call.endsWith('/p-1'))).toBe(false);
  });

  test('an unknown id is a 404 answer, not a crash', async () => {
    mockApi({
      'GET /?page=1&limit=100': { body: { data: [{ id: 'p-1', name: 'Netflix', slug: 'netflix' }], total: 1 } },
    });

    const { text, isError } = await callTool('get_project', { projectId: 'nope' });

    expect(isError).toBe(true);
    expect(text).toContain('rejected:');
    expect(text).toContain('list_projects');
  });
});

const rpcOn = async (
  handlerUnderTest: ReturnType<typeof createMcpHandler>,
  method: string,
  params?: unknown,
): Promise<JsonRpcResult> => {
  const response = await handlerUnderTest.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const body = await response.text();
  const frame = body.split('\n').find((line) => line.startsWith('data:'));
  return JSON.parse(frame ? frame.slice(5) : body) as JsonRpcResult;
};

const toolsOf = async (handlerUnderTest: ReturnType<typeof createMcpHandler>) => {
  const { result } = await rpcOn(handlerUnderTest, 'tools/list');
  return (result?.tools ?? []) as {
    name: string;
    inputSchema?: { properties?: Record<string, unknown> };
  }[];
};

// The answer is what the caller cannot already know: no projectId it just sent, no field uuids
// no tool accepts, no timestamps — and a field type reads back as the NAME the write tools take.
describe('compact answers', () => {
  test('list_data_types resolves field types to names and drops the ids', async () => {
    mockApi({
      'GET /data-types': {
        body: [
          {
            id: 'dt-money',
            name: 'Money',
            projectId: 'p-1',
            createdAt: '2026-09-05T10:00:00.000Z',
            updatedAt: '2026-09-05T10:00:00.000Z',
            declarationStyle: null,
            fields: [
              {
                id: 'f-1',
                name: 'amount',
                dataTypeId: 'INTEGER',
                isPredefinedDataType: true,
                isRequired: true,
                isArray: false,
                parentDataTypeId: 'dt-money',
                projectId: 'p-1',
                constraints: { minimum: 0 },
                enumId: 'e-kind',
                enumValues: ['login'],
              },
            ],
          },
          {
            id: 'dt-listing',
            name: 'Listing',
            projectId: 'p-1',
            fields: [
              {
                id: 'f-2',
                name: 'price',
                dataTypeId: 'dt-money',
                isPredefinedDataType: false,
                isRequired: true,
                isArray: false,
              },
            ],
          },
        ],
      },
    });

    const { text } = await callTool('list_data_types', { projectId: 'p-1' });

    // A project type comes back as its name, so the read can be written straight back.
    expect(text).toContain('"type":"Money"');
    expect(text).toContain('"type":"INTEGER"');
    // Constraints come back as stored, so a read written straight back keeps them.
    expect(text).toContain('"constraints":{"minimum":0}');
    // The enum a field names comes back too, with its subset.
    expect(text).toContain('"enumId":"e-kind"');
    expect(text).toContain('"enumValues":["login"]');
    // The type keeps its own id (update and delete need it); only the field REFERENCE is resolved.
    expect(text).toContain('"id":"dt-money"');
    expect(text).not.toContain('dataTypeId');
    expect(text).not.toContain('isPredefinedDataType');
    expect(text).not.toContain('f-1');
    expect(text).not.toContain('createdAt');
    expect(text).not.toContain('projectId');
    expect(text).not.toContain('declarationStyle');
  });

  test('create_data_type answers with the name and id per element only', async () => {
    mockApi({
      'POST /data-types': {
        body: {
          id: 'dt-1',
          name: 'Listing',
          projectId: 'p-1',
          createdAt: '2026-09-05T10:00:00.000Z',
          fields: [
            { id: 'f-1', name: 'title', dataTypeId: 'STRING', isPredefinedDataType: true },
            { id: 'f-2', name: 'beds', dataTypeId: 'INTEGER', isPredefinedDataType: true },
          ],
        },
        status: 201,
      },
    });

    const { text, isError } = await callTool('create_data_type', {
      projectId: 'p-1',
      dataTypes: [{ name: 'Listing',
      fields: [{ name: 'title', type: 'STRING', isRequired: true, isArray: false }] }]
    });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'Listing', id: 'dt-1' }] });
  });

  test('a list of like objects comes as a TOON table, the keys named once', async () => {
    mockApi({ 'GET /services': { body: [{ id: 's-1', name: 'Gateway', baseUrl: '/api/gateway' }] } });
    const { text } = await callTool('list_services', { projectId: 'p-1' });
    expect(text).toBe('[1]{id,name,baseUrl}:\n  s-1,Gateway,/api/gateway');
  });
});

describe('update_project', () => {
  test('changes name and description, and sends nothing else', async () => {
    const { calls } = mockApi({ 'PATCH /p-1': { body: { id: 'p-1', name: 'Shop', slug: 'shop' } } });

    const { text, isError } = await callTool('update_project', { projectId: 'p-1', name: 'Shop', description: 'Orders' });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toEqual({ id: 'p-1', name: 'Shop', slug: 'shop' });
    expect(calls).toEqual(['PATCH /api/project-service/p-1']);
  });

  test('has no slug argument: the address is not changed from here', async () => {
    const tools = await toolsOf(handler);
    const schema = tools.find((tool) => tool.name === 'update_project')?.inputSchema as { properties?: Record<string, unknown> };
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(['description', 'name', 'projectId', 'responseFormat']);
  });
});

describe('create_project', () => {
  test('creates a project and answers with the id every other tool needs', async () => {
    const { calls } = mockApi({
      'POST /': {
        body: { id: 'p-9', name: 'Airbnb', slug: 'airbnb', architecture: 'microservice' },
        status: 201,
      },
    });

    const { text, isError } = await callTool('create_project', {
      name: 'Airbnb',
      architecture: 'microservice',
    });

    expect(isError).toBe(false);
    expect(text).toContain('p-9');
    expect(calls).toContain('POST /api/project-service/');
  });

  test('derives the slug from the name when it is omitted', async () => {
    let sent: Record<string, unknown> = {};
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'p-9', name: 'x', slug: 'x' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    await callTool('create_project', { name: 'My New  Project!' });

    expect(sent.slug).toBe('my-new-project');
  });

  // Name and description only (decision 2026-11-19): the slug is the address tree's and has no tool here.
  test('a project can be updated, in name and description', async () => {
    const { result } = await rpc('tools/list');
    const names = ((result?.tools ?? []) as { name: string }[]).map((tool) => tool.name);
    expect(names).toContain('create_project');
    expect(names).toContain('update_project');
  });
});

describe('delete_project', () => {
  const projects = {
    'GET /?page=1&limit=100': {
      body: { data: [{ id: 'p-1', name: 'Repro', slug: 'repro' }], total: 1, page: 1, limit: 100 },
    },
  };

  test('is registered and marked destructive', async () => {
    const { result } = await rpc('tools/list');
    const tools = (result?.tools ?? []) as {
      name: string;
      annotations?: { destructiveHint?: boolean };
    }[];
    expect(tools.find((tool) => tool.name === 'delete_project')?.annotations?.destructiveHint).toBe(
      true,
    );
  });

  test('resolves a slug and deletes by id', async () => {
    const { calls } = mockApi({
      ...projects,
      'DELETE /p-1': { body: { success: true } },
    });

    const { text, isError } = await callTool('delete_project', { projectId: 'repro' });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toMatchObject({ deleted: true });
    expect(calls).toContain('DELETE /api/project-service/p-1');
  });

  test('an unknown project is rejected before any DELETE', async () => {
    const { calls } = mockApi(projects);

    const { isError } = await callTool('delete_project', { projectId: 'nope' });

    expect(isError).toBe(true);
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false);
  });

  test('a caller who may not act on the whole project does not get it', async () => {
    const narrowed = createMcpHandler(() =>
      createServer(sessionBackend(credentials), { allowsWholeProject: () => false }),
    );
    const names = (await toolsOf(narrowed)).map((tool) => tool.name);
    expect(names).toContain('delete_service');
    expect(names).not.toContain('delete_project');
  });

  test('a caller bound to one project gets it', async () => {
    const full = createMcpHandler(() =>
      createServer(sessionBackend(credentials), { projects: ['p-1'] }),
    );
    const names = (await toolsOf(full)).map((tool) => tool.name);
    expect(names).toContain('delete_project');
  });
});

describe('search', () => {
  test('passes the query through and answers with ids and names', async () => {
    const { calls } = mockApi({
      'GET /search?q=payment': {
        body: [{ type: 'service', id: 's-9', title: 'Payment Service' }],
      },
    });

    const { text, isError } = await callTool('search', { projectId: 'p-1', query: 'payment' });

    expect(isError).toBe(false);
    expect(text).toContain('s-9');
    expect(calls).toContain('GET /api/project-service/p-1/search');
  });
});

describe('list_field_types', () => {
  test('answers name and label only, dropping everything else the service sends', async () => {
    mockApi({
      'GET /predefined-data-types': {
        body: [{ id: 'x-1', name: 'STRING', label: 'Text', semantics: 'text', createdAt: '2026-01-01' }],
      },
    });

    const { text, isError } = await callTool('list_field_types', {});

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toEqual([{ name: 'STRING', label: 'Text' }]);
  });
});
