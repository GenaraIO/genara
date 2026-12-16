import { describe, expect, test, afterEach } from 'bun:test';

// Every registered tool, called once against a healthy backend. The handlers are where the
// arguments become a request, and a tool that is registered but throws on its first call is
// invisible until an agent tries it -- tools/list says nothing about that.
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, parseJsonOrToon } from './support';
import { sessionBackend } from './support';

const credentials = {
  apiBase: 'https://app.genara.io',
  sessionId: 'test-session',
  userId: 'user-1',
  email: 'someone@example.com',
};

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

// One answer for everything: these tests ask whether the handler runs and shapes a result,
// not what the backend says. An unrouted call would be the interesting failure, and it shows
// up as an error result.
const respondAll = () => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    const { pathname, search } = new URL(url);
    // Four shapes the callers actually destructure: the paged project list, a can-delete
    // check, a written table, and a plain collection. Anything else would fail INSIDE the handler and read
    // like a bug in the tool rather than a gap in this stub.
    const body = search.includes('page=')
      ? { data: [{ id: 'p-1', slug: 'alpha', name: 'Alpha' }], total: 1 }
      : pathname.endsWith('/can-delete')
        ? { canDelete: true, references: [] }
        : pathname.includes('/tables') && init?.method && init.method !== 'GET'
          ? { id: 't-1', databaseId: 'd-1', name: 'orders', columns: [], foreignKeys: [] }
          : pathname.includes('/enums') && init?.method && init.method !== 'GET'
            ? { id: 'e-1', name: 'Kind', kind: 'string', members: [] }
          : /\/databases/.test(pathname) && init?.method && init.method !== 'GET'
            ? { id: 'd-1', name: 'shop', workflowId: 'wf-1' }
          : [];
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
};

const handler = createMcpHandler(() => createServer(sessionBackend(credentials)));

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

const P = { projectId: 'p-1' };

const cases: [string, Record<string, unknown>][] = [
  ['whoami', {}],
  ['list_projects', {}],
  ['get_project', P],
  ['list_field_types', {}],
  ['list_services', P],
  ['list_data_types', P],
  ['list_data_types', { ...P, view: 'summary' }],
  ['list_tables', P],
  ['list_table_design_hints', P],
  ['create_table', { ...P, tables: [{ databaseId: 'd-1', name: 'orders', columns: [{ name: 'id', type: 'uuid', primaryKey: true }] }] }],
  ['list_databases', P],
  ['create_database', { ...P, databases: [{ name: 'shop' }] }],
  ['update_database', { ...P, id: 'd-1', description: 'Central store' }],
  ['delete_database', { ...P, id: 'd-1' }],
  ['link_database', { ...P, id: 'd-1', serviceId: 's-1', access: 'read' }],
  ['unlink_database', { ...P, id: 'd-1', serviceId: 's-1' }],
  ['get_git_target', P],
  ['set_git_target', { ...P, host: 'github', repository: 'acme/shop', defaultBranch: 'main', updateMode: 'always-pr' }],
  ['remove_git_target', P],
  ['publish_git', P],
  ['get_git_publish', P],
  ['get_git_publish', { ...P, runId: '6f1d2c3e-1b2a-4c5d-8e9f-0a1b2c3d4e5f' }],
  ['list_external_tools', P],
  ['create_external_tool', { ...P, tools: [{ name: 'gitlab', description: 'Code host' }] }],
  ['update_external_tool', { ...P, id: 't-1', description: null }],
  ['delete_external_tool', { ...P, id: 't-1' }],
  ['list_rule_sets', P],
  ['create_rule_set', { ...P, ruleSets: [{ name: 'Email address', fieldType: 'STRING', constraints: { format: 'email' } }] }],
  ['update_rule_set', { ...P, ruleSetId: 'rs-1', description: null }],
  ['delete_rule_set', { ...P, ruleSetId: 'rs-1' }],
  ['replace_table', { ...P, tableId: 't-1', name: 'orders', columns: [{ id: 'c-1', name: 'id', type: 'uuid', primaryKey: true }], indexes: [{ unique: true, columns: [{ columnId: 'c-1', direction: 'desc' }] }] }],
  ['delete_table', { ...P, tableId: 't-1' }],
  ['list_enums', P],
  ['check_references', { ...P, kind: 'enum', id: 'e-1' }],
  ['create_enum', { ...P, enums: [{ name: 'Kind', kind: 'string', members: [{ name: 'Login', value: 'login' }] }] }],
  ['update_enum', { ...P, enumId: 'e-1', members: [{ name: 'Login', value: 'login' }] }],
  ['delete_enum', { ...P, enumId: 'e-1' }],
  ['list_endpoints', { ...P, serviceId: 's-1' }],
  ['search', { ...P, query: 'user' }],
  ['list_environment_variables', P],
  ['create_service', { ...P, services: [{ name: 'api' }] }],
  ['update_project', { ...P, name: 'Shop' }],
  ['update_service', { ...P, serviceId: 's-1', name: 'api2' }],
  ['delete_service', { ...P, serviceId: 's-1' }],
  ['update_data_type', { ...P, dataTypeId: 'dt-1', name: 'User2' }],
  ['create_endpoint', { ...P, endpoints: [{ serviceId: 's-1', name: 'list', path: '/users' }] }],
  ['update_endpoint', { ...P, serviceId: 's-1', endpointId: 'ep-1', name: 'list2' }],
  ['delete_endpoint', { ...P, serviceId: 's-1', endpointId: 'ep-1' }],
  ['create_environment_variable', { ...P, variables: [{ key: 'API_URL', value: 'https://x' }] }],
  ['update_environment_variable', { ...P, variableId: 'v-1', value: 'https://y' }],
  ['delete_environment_variable', { ...P, variableId: 'v-1' }],
];

describe('create_database kind', () => {
  const stubCreate = () => {
    const bodies: unknown[] = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
      return new Response(JSON.stringify({ id: 'd-1', name: 'shop', kind: 'collection' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    return bodies;
  };

  test('passes kind through and returns it', async () => {
    const bodies = stubCreate();

    const { isError, text } = await callTool('create_database', { ...P, databases: [{ name: 'shop', kind: 'collection' }] });

    expect(isError).toBe(false);
    expect(bodies[0]).toEqual({ name: 'shop', kind: 'collection' });
    expect(parseJsonOrToon(text)).toEqual({ created: 1, failed: 0, results: [{ name: 'shop', id: 'd-1' }] });
  });

  test('refuses an unknown kind', async () => {
    stubCreate();

    const { isError } = await callTool('create_database', { ...P, databases: [{ name: 'shop', kind: 'graph' }] });

    expect(isError).toBe(true);
  });

});

describe('every tool handler runs', () => {
  test.each(cases)('%s answers without an error', async (name, args) => {
    respondAll();

    const { isError, text } = await callTool(name, args);

    expect({ name, isError, text }).toMatchObject({ isError: false });
  });
});

describe('check_references', () => {
  // An endpoint is identified by its service; without one the id is ambiguous, and answering
  // "no references" would be a licence to delete.
  test('insists on a serviceId for an endpoint', async () => {
    respondAll();

    const { isError, text } = await callTool('check_references', {
      ...P,
      kind: 'endpoint',
      id: 'ep-1',
    });

    expect(isError).toBe(true);
    expect(text).toContain('serviceId');
  });
});

describe('list_data_types summary', () => {
  // The small view answers "which types are unused" in one call; the full list does not fit a model's window.
  test('names each type with its field count and what uses it, empty when nothing does', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = new URL(url).pathname.endsWith('/data-types/references')
        ? { 'dt-1': ['orders-service', 'OrderShipped'] }
        : [
            { id: 'dt-1', name: 'Order', fields: [{ name: 'id' }, { name: 'total' }] },
            { id: 'dt-2', name: 'Coupon' },
          ];
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const { isError, text } = await callTool('list_data_types', { ...P, view: 'summary' });

    expect(isError).toBe(false);
    expect(parseJsonOrToon(text)).toEqual([
      'Order (2 fields): used by orders-service, OrderShipped',
      'Coupon (0 fields): unused',
    ]);
  });
});

describe('list_services', () => {
  // A summary of the services must not need one more call per service.
  test('names each service with its description and base URL', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          { id: 's-1', name: 'orders-service', description: 'Orders from checkout to delivery', baseUrl: '/api/orders', createdAt: 'x' },
          { id: 's-2', name: 'worker', description: null, baseUrl: null },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const { text } = await callTool('list_services', P);

    expect(parseJsonOrToon(text)).toEqual([
      { id: 's-1', name: 'orders-service', description: 'Orders from checkout to delivery', baseUrl: '/api/orders' },
      { id: 's-2', name: 'worker' },
    ]);
  });
});
