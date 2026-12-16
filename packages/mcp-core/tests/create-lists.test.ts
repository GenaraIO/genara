import { describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { GenaraApiError, type Backend } from '../src/index';
import { buildNameIndex } from '../src/batch';
import { createServer, parseJsonOrToon } from './support';

type Call = { method: string; path: string; body?: unknown };
type Answer = { created: number; failed: number; results: { name: string; id?: string; error?: string; elementIds?: string[] }[]; note?: string };

// A project-service stand-in: a GET answers from `rows` (or fails when it holds an error), a create echoes its body with a new id.
function buildBackend(rows: Record<string, unknown>) {
  const calls: Call[] = [];
  let next = 1;
  const backend: Backend = {
    who: { apiBase: 'test' },
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      calls.push({ method, path, body });
      const row = rows[path.split('/').slice(2).join('/')];
      if (row instanceof Error) throw row;
      if (method === 'GET') return (row ?? []) as T;
      if ((body as { path?: string }).path === '/clash') throw new GenaraApiError(409, 'path: ERR_CONFLICT');
      if ((body as { path?: string }).path === '/odd') throw new Error('socket closed');
      if (path.endsWith('/canvas')) return { success: true, version: 2 } as T;
      if (method === 'PUT') return { id: path.split('/').pop(), columns: [], ...(body as object) } as T;
      return { id: `id-${next++}`, ...(body as object) } as T;
    },
  };
  return { backend, calls };
}

async function call(backend: Backend, name: string, args: Record<string, unknown>) {
  const handler = createMcpHandler(() => createServer(backend));
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { projectId: 'p-1', ...args } } }),
    }),
  );
  const frame = (await response.text()).split('\n').find((line) => line.startsWith('data:'))!;
  const result = JSON.parse(frame.slice(5)).result as { isError?: boolean; content: { text: string }[] };
  return { isError: result.isError === true, answer: parseJsonOrToon(result.content[0]!.text) as Answer };
}

const posted = (calls: Call[], suffix: string) => calls.filter((each) => each.method === 'POST' && each.path.endsWith(suffix)).map((each) => each.body as Record<string, unknown>);

describe('create tools take lists', () => {
  test('endpoints name their service and data types, and every element answers in input order', async () => {
    const { backend, calls } = buildBackend({ services: [{ id: 's-1', name: 'lending' }], 'data-types': [{ id: 'dt-1', name: 'Book' }] });
    const { isError, answer } = await call(backend, 'create_endpoint', {
      endpoints: [
        { serviceId: 'lending', name: 'add', method: 'POST', path: '/books', bodyDatatypeId: 'Book', responseDataTypes: [{ httpStatusCode: 201, dataTypeId: 'Book' }, { httpStatusCode: 200, dataTypeId: 'STRING', isPredefinedDataType: true }, { httpStatusCode: 204 }] },
        { serviceId: 's-1', name: 'get', path: '/clash' },
        { serviceId: 's-1', name: 'odd', path: '/odd' },
      ],
    });
    expect(isError).toBe(false);
    expect(answer).toEqual({ created: 1, failed: 2, results: [{ name: 'add', id: 'id-1' }, { name: 'get', error: expect.stringContaining('path: ERR_CONFLICT — method was left out and taken as GET') }, { name: 'odd', error: 'socket closed' }] });
    const [first] = posted(calls, '/s-1/endpoints');
    expect(first).toMatchObject({ bodyDatatypeId: 'dt-1', responseDataTypes: [{ dataTypeId: 'dt-1' }, { dataTypeId: 'STRING' }, { httpStatusCode: 204 }] });
  });

  test('an endpoint without name is called "METHOD /path"; a clash with a sent method keeps the plain error', async () => {
    const { backend, calls } = buildBackend({});
    const { answer } = await call(backend, 'create_endpoint', {
      endpoints: [
        { serviceId: 's-1', path: '/books/:id' },
        { serviceId: 's-1', method: 'DELETE', path: '/books/:id' },
        { serviceId: 's-1', name: 'put', method: 'PUT', path: '/clash' },
      ],
    });
    expect(answer.results).toEqual([{ name: 'GET /books/:id', id: 'id-1' }, { name: 'DELETE /books/:id', id: 'id-2' }, { name: 'put', error: 'path: ERR_CONFLICT' }]);
    expect(posted(calls, '/s-1/endpoints').map((body) => body.name)).toEqual(['GET /books/:id', 'DELETE /books/:id', 'put']);
  });

  test('create_table takes one databaseId for every table that names none, and says when there is none', async () => {
    const { backend, calls } = buildBackend({ databases: [{ id: 'd-1', name: 'library' }] });
    const key = { name: 'id', type: 'uuid', primaryKey: true };
    const { answer } = await call(backend, 'create_table', { databaseId: 'library', tables: [{ name: 'books', columns: [key] }, { databaseId: 'd-2', name: 'loans', columns: [key] }] });
    expect(answer.created).toBe(2);
    expect(posted(calls, '/tables').map((body) => body.databaseId)).toEqual(['d-1', 'd-2']);
    const none = await call(backend, 'create_table', { tables: [{ name: 'members', columns: [key] }] });
    expect(none.answer.results[0]!.error).toContain('databaseId: send it on the table or once next to tables');
  });

  test('a list or object sent as JSON text is taken as the list or object', async () => {
    const { backend, calls } = buildBackend({ databases: [{ id: 'd-1', name: 'library' }] });
    const tables = JSON.stringify([{ databaseId: 'library', name: 'books', columns: [{ name: 'id', type: 'uuid', primaryKey: true }] }]);
    const { isError, answer } = await call(backend, 'create_table', { tables: ` ${tables}` });
    expect(isError).toBe(false);
    expect(answer.created).toBe(1);
    expect(posted(calls, '/tables')).toHaveLength(1);
    // Text that is no JSON reaches zod unchanged, which refuses it with a validation error instead of an answer.
    expect((await call(backend, 'create_table', { tables: '[not json' })).isError).toBe(true);
  });

  test('a list in which every element fails is an error answer', async () => {
    const { backend } = buildBackend({});
    const { isError, answer } = await call(backend, 'create_endpoint', { endpoints: [{ serviceId: 's-1', name: 'get', path: '/clash' }] });
    expect(isError).toBe(true);
    expect(answer.failed).toBe(1);
  });

  test('a name two elements share is refused for that element only', async () => {
    const { backend } = buildBackend({ services: [{ id: 's-1', name: 'twin' }, { id: 's-2', name: 'twin' }] });
    const { answer } = await call(backend, 'create_process', { processes: [{ serviceId: 'twin', name: 'a', description: 'x' }, { serviceId: 's-2', name: 'b', description: 'y' }] });
    expect(answer.results[0]!.error).toBe('"twin" names 2 elements; give the id instead');
    expect(answer.results[1]!.id).toBeDefined();
  });

  test('a later data type names an earlier one of the same list, a field names its enum and rule set', async () => {
    const { backend, calls } = buildBackend({ 'data-types': [{ id: 'dt-base', name: 'Base' }], enums: [{ id: 'e-1', name: 'Kind' }], 'rule-sets': [{ id: 'rs-1', name: 'Short' }] });
    const { answer } = await call(backend, 'create_data_type', {
      dataTypes: [
        { name: 'Book', baseTypeIds: ['Base'], fields: [{ name: 'kind', type: 'STRING', isRequired: true, isArray: false, enumId: 'Kind', ruleSetId: 'Short' }, { name: 'title', type: 'STRING', isRequired: true, isArray: false }] },
        { name: 'Novel', baseTypeIds: ['Book'] },
      ],
    });
    expect(answer.created).toBe(2);
    const [book, novel] = posted(calls, '/data-types');
    expect(book).toMatchObject({ baseTypeIds: ['dt-base'], fields: [{ enumId: 'e-1', ruleSetId: 'rs-1' }, { name: 'title' }] });
    expect(novel!.baseTypeIds).toEqual([answer.results[0]!.id]);
  });

  test('a table names its database and enum, and a later table keys into an earlier one', async () => {
    const { backend, calls } = buildBackend({ databases: [{ id: 'd-1', name: 'library' }], enums: [{ id: 'e-1', name: 'Kind' }] });
    const key = { name: 'id', type: 'uuid', primaryKey: true };
    const { answer } = await call(backend, 'create_table', {
      tables: [
        { databaseId: 'library', name: 'books', columns: [key, { name: 'kind', type: 'text', enumId: 'Kind' }] },
        { databaseId: 'd-1', name: 'loans', columns: [key, { name: 'book_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['book_id'], targetTableId: 'books' }] },
      ],
    });
    expect(answer.created).toBe(2);
    const [books, loans] = posted(calls, '/tables');
    expect(books).toMatchObject({ databaseId: 'd-1', columns: [{ name: 'id' }, { enumId: 'e-1' }] });
    expect((loans!.foreignKeys as { targetTableId: string }[])[0]!.targetTableId).toBe(answer.results[0]!.id!);
    expect(calls.filter((each) => each.method === 'GET' && each.path.endsWith('/tables'))).toHaveLength(1);
  });

  test('camelCase table, column and index names become snake_case, and references by the old name still find them', async () => {
    const { backend, calls } = buildBackend({ databases: [{ id: 'd-1', name: 'library' }] });
    const key = { name: 'id', type: 'uuid', primaryKey: true };
    const { answer } = await call(backend, 'create_table', {
      tables: [
        { databaseId: 'library', name: 'BookItems', columns: [key] },
        {
          databaseId: 'library',
          name: 'loans',
          columns: [key, { name: 'bookId', type: 'uuid' }],
          foreignKeys: [{ columnIds: ['bookId'], targetTableId: 'BookItems' }],
          indexes: [{ name: 'byBook', unique: false, columns: [{ columnId: 'bookId' }] }],
        },
      ],
    });
    expect(answer.results.map((each) => each.name)).toEqual(['book_items', 'loans']);
    expect(answer.note).toContain('renamed BookItems → book_items, bookId → book_id, byBook → by_book');
    const [items, loans] = posted(calls, '/tables');
    expect(items!.name).toBe('book_items');
    const columns = loans!.columns as { id: string; name: string }[];
    expect(columns[1]!.name).toBe('book_id');
    expect(loans!.foreignKeys).toMatchObject([{ columnIds: [columns[1]!.id], targetTableId: answer.results[0]!.id }]);
    expect(loans!.indexes).toMatchObject([{ name: 'by_book', columns: [{ columnId: columns[1]!.id }] }]);
  });

  test('replace_table renames camelCase columns and says so; a call without one has no note', async () => {
    const { backend } = buildBackend({ tables: [{ id: 't-1', name: 'loans', columns: [{ id: 'c-1', name: 'book_id', type: 'uuid' }], indexes: [] }] });
    const renamed = await call(backend, 'replace_table', { tableId: 't-1', columns: [{ name: 'bookId', type: 'uuid', primaryKey: true }] });
    expect(renamed.answer.note).toContain('bookId → book_id');
    const plain = await call(backend, 'replace_table', { tableId: 't-1', name: 'loans' });
    expect(plain.answer.note).toBeUndefined();
  });

  test('replace_table, update_data_type and update_endpoint take names too', async () => {
    const { backend, calls } = buildBackend({ enums: [{ id: 'e-1', name: 'Kind' }], 'data-types': [{ id: 'dt-1', name: 'Book' }], 'rule-sets': [{ id: 'rs-1', name: 'Short' }] });
    await call(backend, 'replace_table', { tableId: 't-1', columns: [{ name: 'kind', type: 'text', enumId: 'Kind', primaryKey: true }] });
    await call(backend, 'replace_table', { tableId: 't-1', name: 'renamed' });
    await call(backend, 'update_data_type', { dataTypeId: 'dt-2', baseTypeIds: ['Book'], fields: [{ name: 'k', type: 'STRING', isRequired: true, isArray: false, ruleSetId: 'Short', enumId: 'Kind' }] });
    await call(backend, 'update_data_type', { dataTypeId: 'dt-2', name: 'Other' });
    await call(backend, 'update_endpoint', { serviceId: 's-1', endpointId: 'ep-1', bodyDatatypeId: 'Book' });
    const writes = calls.filter((each) => each.method === 'PUT' || each.method === 'PATCH').map((each) => each.body as Record<string, unknown>);
    expect(writes[0]).toMatchObject({ columns: [{ enumId: 'e-1' }] });
    expect(writes[1]).toEqual({ name: 'renamed' });
    expect(writes[2]).toMatchObject({ baseTypeIds: ['dt-1'], fields: [{ ruleSetId: 'rs-1', enumId: 'e-1' }] });
    expect(writes[3]).toEqual({ name: 'Other' });
    expect(writes[4]).toMatchObject({ bodyDatatypeId: 'dt-1' });
  });

  test('variables name their services in serviceIds and overrides', async () => {
    const { backend, calls } = buildBackend({ services: [{ id: 's-1', name: 'orders' }] });
    const { answer } = await call(backend, 'create_environment_variable', { variables: [{ key: 'API_URL', serviceIds: ['orders'], overrides: { orders: 'https://x' } }, { key: 'PLAIN' }] });
    expect(answer.results.map((row) => row.name)).toEqual(['API_URL', 'PLAIN']);
    expect(posted(calls, '/variables')[0]).toMatchObject({ serviceIds: ['s-1'], overrides: { 's-1': 'https://x' } });
  });

  test('an event names its payload type, a process its service', async () => {
    const { backend, calls } = buildBackend({ services: [{ id: 's-1', name: 'orders' }], 'data-types': [{ id: 'dt-1', name: 'Order' }] });
    await call(backend, 'create_event', { events: [{ name: 'order.placed', payloadDataTypeId: 'Order' }] });
    await call(backend, 'create_process', { processes: [{ serviceId: 'orders', name: 'Store', description: 'x' }] });
    expect(posted(calls, '/events')[0]!.payloadDataTypeId).toBe('dt-1');
    expect(posted(calls, '/s-1/processes')).toHaveLength(1);
  });

  test('a list the caller may not read leaves ids as they are', async () => {
    const { backend, calls } = buildBackend({ services: new GenaraApiError(403, 'refused') });
    const { answer } = await call(backend, 'create_process', { processes: [{ serviceId: 's-9', name: 'Store', description: 'x' }] });
    expect(answer.created).toBe(1);
    expect(posted(calls, '/s-9/processes')).toHaveLength(1);
  });

  test('elements without references read no list', async () => {
    const { backend, calls } = buildBackend({});
    await call(backend, 'create_cron_job', { cronJobs: [{ name: 'a', schedule: '0 3 * * *' }, { name: 'b', schedule: '0 4 * * *' }] });
    expect(calls.map((each) => each.method)).toEqual(['POST', 'POST']);
  });

  test('services: one group note covers every new service, and an unreadable plugin list only drops the note', async () => {
    const nest = [{ pluginId: 'genara/nestjs', enabled: true, serviceIds: [], config: { options: { groups: [{ name: 'app', serviceIds: ['s-old'] }] } } }];
    const grouped = await call(buildBackend({ plugins: nest }).backend, 'create_service', { services: [{ name: 'a' }, { name: 'b' }] });
    expect(grouped.answer.note).toContain('2 new services are in no genara/nestjs group');
    const refused = await call(buildBackend({ plugins: new GenaraApiError(403, 'refused') }).backend, 'create_service', { services: [{ name: 'a' }] });
    expect(refused.answer).toEqual({ created: 1, failed: 0, results: [{ name: 'a', id: 'id-1' }] });
  });

  test('services that all fail read no plugin list', async () => {
    const { backend, calls } = buildBackend({ services: new GenaraApiError(409, 'name: ERR_CONFLICT') });
    const { isError } = await call(backend, 'create_service', { services: [{ name: 'a' }] });
    expect(isError).toBe(true);
    expect(calls.some((each) => each.path.endsWith('/plugins'))).toBe(false);
  });

  test('workflow steps name their endpoint by "METHOD /path" and their service by name; one bad workflow does not stop the next', async () => {
    const palette = { endpoints: [{ id: 'ep-1', label: 'POST /orders', serviceId: 's-1' }], processes: [], events: [], databases: [], services: [{ id: 's-1', label: 'orders', serviceId: 's-1' }] };
    const { backend, calls } = buildBackend({ 'workflows/palette': palette, 'workflows/id-1/canvas': { elements: {}, connectors: {}, version: 1 } });
    const { answer } = await call(backend, 'create_workflow', {
      workflows: [
        { name: 'Bad', steps: [{ kind: 'endpoint', refId: 'GET /nowhere' }] },
        { name: 'Checkout', steps: [{ kind: 'actor', name: 'World' }, { kind: 'endpoint', refId: 'POST /orders' }, { kind: 'service', refId: 'orders' }] },
      ],
    });
    expect(answer.results[0]!.error).toContain('unknown endpoint "GET /nowhere"');
    expect(answer.results[1]!.elementIds).toHaveLength(3);
    expect(calls.filter((each) => each.path.endsWith('/palette'))).toHaveLength(1);
  });
});

describe('buildNameIndex', () => {
  test('reads its list once, and knows what joined through add', async () => {
    let reads = 0;
    const index = buildNameIndex(async () => {
      reads += 1;
      return [{ id: 'a-1', name: 'a' }];
    });
    index.add({ id: 'b-1', name: 'b' });
    expect(await index.resolveAll(['a', 'b', 'a-1', 'c'])).toEqual(['a-1', 'b-1', 'a-1', 'c']);
    expect(reads).toBe(1);
  });

  test('counts an element once when the list read after its creation already holds it', async () => {
    const index = buildNameIndex(async () => [{ id: 'a-1', name: 'a' }]);
    index.add({ id: 'a-1', name: 'a' });
    expect(await index.resolve('a')).toBe('a-1');
  });
});
