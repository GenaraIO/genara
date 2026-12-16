import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJsonOrToon } from './parse-json-or-toon';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-mcp-workflows-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../server/data');
const { handleMcpRequest } = await import('../../lib/mcp/handler');

type RpcResult = { result?: { content?: { text: string }[]; isError?: boolean } };
let nextId = 1;

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const response = await handleMcpRequest(
    new Request('http://127.0.0.1:3000/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', host: '127.0.0.1:3000' },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const text = await response.text();
  const data = text.startsWith('{') ? text : (text.split('\n').find((line) => line.startsWith('data:')) ?? 'data: {}').slice(5);
  const result = (JSON.parse(data) as RpcResult).result;
  return { isError: result?.isError === true, text: result?.content?.[0]?.text ?? '' };
}

const read = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const answer = await callTool(name, args);
  expect(answer.isError).toBe(false);
  return parseJsonOrToon(answer.text) as T;
};

// The id of the one element a create call made.
const create = async (name: string, args: Record<string, unknown>): Promise<string> => (await read<{ results: { id: string }[] }>(name, args)).results[0]!.id;

let projectId = '';

beforeAll(async () => {
  await prepareData(['genara-db']);
  projectId = (await read<{ id: string }>('create_project', { name: 'Mcp Flows' })).id;
});

describe('mcp workflow tools', () => {
  it('creates an endpoint whose 204 response has no data type', async () => {
    await create('create_service', { projectId, services: [{ name: 'shelf' }] });
    const made = await callTool('create_endpoint', { projectId, endpoints: [{ serviceId: 'shelf', name: 'remove-book', method: 'DELETE', path: '/books/:id', responseDataTypes: [{ httpStatusCode: 204 }] }] });
    expect(made.text).not.toContain('Invalid input');
    expect(made.isError).toBe(false);
  });

  it('models services, a database, types, tables and endpoints in lists, by name, and reports a failure per element', async () => {
    type Answer = { created: number; failed: number; results: { name: string; id?: string; error?: string }[] };
    await create('create_service', { projectId, services: [{ name: 'lending', baseUrl: '/lending' }] });
    await create('create_database', { projectId, databases: [{ name: 'lending-db' }] });
    const types = await read<Answer>('create_data_type', {
      projectId,
      dataTypes: [{ name: 'Book', fields: [{ name: 'isbn', type: 'STRING', isRequired: true, isArray: false }] }, { name: 'Novel', baseTypeIds: ['Book'] }],
    });
    expect(types.created).toBe(2);
    const tables = await read<Answer>('create_table', {
      projectId,
      tables: [
        { databaseId: 'lending-db', name: 'books', columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'isbn', type: 'text', unique: true }] },
        { databaseId: 'lending-db', name: 'loans', columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'book_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['book_id'], targetTableId: 'books' }] },
      ],
    });
    const endpoints = await read<Answer>('create_endpoint', {
      projectId,
      endpoints: [
        { serviceId: 'lending', name: 'add-book', method: 'POST', path: '/books', bodyDatatypeId: 'Book', responseDataTypes: [{ httpStatusCode: 201, dataTypeId: 'Novel' }] },
        { serviceId: 'lending', name: 'remove-book', method: 'DELETE', path: '/books/:id', responseDataTypes: [{ httpStatusCode: 204 }] },
        { serviceId: 'lending', name: 'add-again', method: 'POST', path: '/books' },
      ],
    });
    expect(endpoints.results.map((row) => row.name)).toEqual(['add-book', 'remove-book', 'add-again']);
    expect([endpoints.created, endpoints.failed]).toEqual([2, 1]);
    expect(endpoints.results.at(-1)?.error).toContain('path: ERR_CONFLICT {"method":"POST","path":"/books"}');
    const stored = await read<{ name: string; columns: { id: string; name: string }[]; indexes?: { unique: boolean; columns: { columnId: string }[] }[]; foreignKeys: { targetTableId: string }[] }[]>('list_tables', { projectId });
    const books = stored.find((table) => table.name === 'books')!;
    expect(books.indexes).toEqual([expect.objectContaining({ unique: true, columns: [expect.objectContaining({ columnId: books.columns.find((column) => column.name === 'isbn')!.id })] })]);
    expect(stored.find((table) => table.name === 'loans')!.foreignKeys[0]!.targetTableId).toBe(tables.results[0]!.id!);
    const flow = await read<Answer>('create_workflow', { projectId, workflows: [{ name: 'Lend', steps: [{ kind: 'actor', name: 'World' }, { kind: 'endpoint', refId: 'POST /books' }, { kind: 'database', refId: 'lending-db' }], links: [{ from: 0, to: 1 }] }] });
    expect(flow.created).toBe(1);
    expect(await callTool('delete_workflow', { projectId, workflowId: flow.results[0]!.id! })).toMatchObject({ isError: false });
  });

  it('names the method and path of a clashing endpoint, so a missing method is visible', async () => {
    await create('create_service', { projectId, services: [{ name: 'desk' }] });
    await create('create_endpoint', { projectId, endpoints: [{ serviceId: 'desk', name: 'get-book', path: '/:id' }] });
    const clash = await callTool('create_endpoint', { projectId, endpoints: [{ serviceId: 'desk', name: 'delete-book', path: '/:id' }] });
    expect(clash.isError).toBe(true);
    expect(parseJsonOrToon(clash.text).results[0].error).toContain('path: ERR_CONFLICT {"method":"GET","path":"/:id"}');
    const service = await callTool('create_service', { projectId, services: [{ name: 'desk' }] });
    expect(parseJsonOrToon(service.text).results[0].error).toContain('name: ERR_SERVICE_NAME_EXISTS');
  });

  it('draws, reads, lays out, edits and deletes a workflow, and derives the service dependencies', async () => {
    const services = await read<{ results: { id: string }[] }>('create_service', { projectId, services: [{ name: 'orders' }, { name: 'billing' }] });
    const [orders, billing] = services.results;
    const endpoints = await read<{ results: { id: string }[] }>('create_endpoint', {
      projectId,
      endpoints: [{ serviceId: 'orders', name: 'create-order', method: 'POST', path: '/orders' }, { serviceId: 'billing', name: 'charge', method: 'POST', path: '/charge' }],
    });
    const [first, second] = endpoints.results;

    const id = await create('create_workflow', { projectId, workflows: [{ name: 'Checkout', steps: [{ kind: 'actor', name: 'Customer' }, { kind: 'endpoint', refId: first!.id }, { kind: 'endpoint', refId: second!.id }], links: [{ from: 0, to: 1 }, { from: 1, to: 2 }] }] });

    const flow = await read<{ elements: { id: string; type: string; label: string }[]; connectors: { from: string; to: string }[] }>('get_workflow', { projectId, workflowId: id });
    expect(flow.elements.map((element) => element.label).sort()).toEqual(['Customer', 'POST /charge', 'POST /orders']);
    expect(flow.connectors).toHaveLength(2);
    expect((await read<{ name: string }[]>('list_workflows', { projectId })).map((row) => row.name)).toEqual(['Checkout']);
    expect(await read<{ fromServiceId: string; toServiceId: string }[]>('list_service_dependencies', { projectId })).toEqual([expect.objectContaining({ fromServiceId: orders!.id, toServiceId: billing!.id })]);

    expect((await callTool('layout_workflow', { projectId, workflowId: id })).isError).toBe(false);
    const added = await callTool('add_workflow_steps', { projectId, workflowId: id, steps: [{ kind: 'actor', name: 'Support' }] });
    expect(added.isError).toBe(false);
    const customer = flow.elements.find((element) => element.label === 'Customer')!;
    expect((await callTool('remove_workflow_elements', { projectId, workflowId: id, elementIds: [customer.id] })).isError).toBe(false);
    const after = await read<{ elements: { label: string }[]; connectors: unknown[] }>('get_workflow', { projectId, workflowId: id });
    expect(after.elements.map((element) => element.label).sort()).toEqual(['POST /charge', 'POST /orders', 'Support']);
    expect(after.connectors).toHaveLength(1);
    expect((await callTool('update_workflow', { projectId, workflowId: id, name: 'Checkout v2' })).isError).toBe(false);
    expect((await callTool('delete_workflow', { projectId, workflowId: id })).isError).toBe(false);
    expect(await read<unknown[]>('list_workflows', { projectId })).toEqual([]);
  });
});
