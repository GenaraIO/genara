import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { applyModel, readLines, readModelFile } from '../src/apply';
import { describeState, formatFile, quoteFields, writeConnections, writeThings, type StoredModel } from '../src/language';
import { splitLine } from '../src/lines';
import { run } from '../src/program';
import { setTransport, type ApiRequest } from '../src/transport';

const P = '/project-service/p';
const at = (type: string, id: string) => ({ type, id }) as never;

// Two services; orders has a database of its own name.
const STORED: StoredModel = {
  rows: {
    services: [{ id: 's1', name: 'orders', baseUrl: '/' }, { id: 's2', name: 'billing', baseUrl: '/billing' }],
    databases: [{ id: 'd1', name: 'orders', kind: 'relational' }],
    enums: [{ id: 'n1', name: 'State', members: [{ name: 'open', value: 'open' }, { name: 'paid', value: 'paid' }] }],
    'data-types': [
      { id: 't1', name: 'Order', fields: [{ name: 'id', dataTypeId: 'STRING', isRequired: true }, { name: 'state', dataTypeId: 'STRING', enumId: 'n1', isRequired: true, isNullable: true }, { name: 'codes', dataTypeId: 'STRING', isArray: true, isRequired: false, constraints: { minItems: 1, pattern: '^a b$' } }] },
      { id: 't2', name: 'Special', baseTypeIds: ['t1'], fields: [] },
    ],
    tables: [
      { id: 'b1', name: 'customers', databaseId: 'd1', columns: [{ id: 'id', name: 'id', type: 'uuid', primaryKey: true }] },
      { id: 'b2', name: 'orders', databaseId: 'd1', columns: [{ id: 'c', name: 'customer_id', type: 'uuid', nullable: true }, { id: 's', name: 'state', type: 'text', default: "'open'" }], foreignKeys: [{ columnIds: ['c'], targetTableId: 'b1', targetColumnIds: ['id'], onDelete: 'Cascade' }], indexes: [{ unique: true, columns: [{ columnId: 'c' }, { columnId: 's' }] }, { unique: true, columns: [{ columnId: 's' }] }] },
    ],
    endpoints: [
      { id: 'e1', serviceId: 's1', name: 'list orders', method: 'GET', path: '/orders', responseDataTypes: [{ httpStatusCode: 200, dataTypeId: 't1', isArray: true }] },
      { id: 'e2', serviceId: 's1', name: 'place', method: 'POST', path: '/orders', bodyDatatypeId: 't1', responseDataTypes: [{ httpStatusCode: 201, dataTypeId: 't1' }, { httpStatusCode: 204 }] },
      { id: 'e3', serviceId: 's2', name: 'list orders', method: 'GET', path: '/orders', responseDataTypes: [] },
    ],
    functions: [{ id: 'f1', serviceId: 's2', name: 'charge', description: 'charge', inputDataTypeId: 't1' }],
    'cron-jobs': [{ id: 'j1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC' }],
    actors: [], events: [], 'external-tools': [], variables: [{ id: 'v1', key: 'KEY', kind: 'secret' }],
  },
  connections: [
    { from: at('endpoint', 'e1'), to: at('database', 'd1'), access: 'read' },
    { from: at('endpoint', 'e2'), to: at('database', 'd1'), access: 'read' },
    { from: at('endpoint', 'e2'), to: at('function', 'f1') },
    { from: at('cronJob', 'j1'), to: at('function', 'f1') },
    { from: at('event', 'gone'), to: at('endpoint', 'e3') },
  ],
};

describe('genara model show', () => {
  it('writes each thing as the line that makes it', () => {
    const { lines, more } = writeThings(STORED);
    expect(lines).toEqual([
      'service orders /',
      'service billing /billing',
      'database orders relational',
      'enum State open paid',
      'type Order id:STRING state:State nullable codes:STRING[]? min=1 pattern=^a b$',
      'table customers database=orders id:uuid pk',
      'table orders database=orders unique=customer_id,state customer_id:uuid? ref=customers on-delete=cascade state:text unique default=open',
      'endpoint orders GET /orders 200 Order[]',
      'endpoint orders POST /orders name=place body=Order 201 Order 204',
      'endpoint billing GET /orders',
      'function billing charge input=Order',
      "cron nightly '0 3 * * *'",
      'variable KEY secret',
    ]);
    expect(more).toEqual(['type Special']);
    expect(writeThings(STORED, 'endpoint', 'POST /orders').lines).toHaveLength(1);
  });

  it('names a service where a line covers all it has, and the endpoint where two share a route', () => {
    expect(writeConnections(STORED)).toEqual(['POST /orders charge', 'nightly charge', 'gone billing:GET /orders', 'orders orders read']);
  });

  it('prints a file that apply reads back to the same things', () => {
    const things = writeThings(STORED);
    const text = formatFile(things, writeConnections(STORED));
    expect(text).toContain('# type Special says more than a line can');
    const model = readModelFile('model.yaml', text);
    expect(model.services).toHaveLength(2);
    expect(model.tables![1]).toMatchObject({ databaseId: 'orders', columns: ['customer_id:uuid? ref=customers on-delete=cascade', 'state:text unique default=open'], indexes: [{ unique: true, columns: ['customer_id', 'state'] }] });
    expect(model['data-types']![0]!.fields).toMatchObject([{}, { type: 'State', isNullable: true }, { isArray: true, isRequired: false, constraints: { minItems: 1, pattern: '^a b$' } }]);
    expect(model.connections).toHaveLength(4);
  });
});

describe('what the project still lacks', () => {
  it('names each gap with the line that fills it', () => {
    const text = describeState({ rows: { ...STORED.rows, actors: [{ id: 'a1', name: 'admin', identity: { kind: 'role' } }] }, connections: [] });
    expect(text).toContain('This project: 2 services, 1 database, 2 tables, 2 types, 3 endpoints, 1 function, 0 connections.');
    expect(text).toMatch(/nothing may call orders +genara model connect World orders\n/);
    expect(text).toMatch(/nightly starts nothing +genara model connect nightly <function>\n/);
    expect(describeState({ rows: {}, connections: [] })).toContain('This project is empty.');
  });
});

describe('the lines as commands and in a file', () => {
  let seen: ApiRequest[] = [];
  let printed = '';
  const write = process.stdout.write;
  const lists: Record<string, unknown> = {
    [`${P}/services`]: [{ id: 's1', name: 'shop' }],
    [`${P}/services/shop/endpoints`]: [{ id: 'e1', name: 'browse', method: 'GET', path: '/a' }, { id: 'e9', name: 'get b', method: 'GET', path: '/c' }],
    [`${P}/services/s1/endpoints`]: [{ id: 'e1', name: 'browse', method: 'GET', path: '/a' }],
    [`${P}/flows/palette`]: { services: [{ id: 's1', name: 'shop' }, { id: 's2', name: 'empty' }], endpoints: [{ id: 'e1', label: 'GET /a', detail: 'shop', serviceId: 's1' }, { id: 'e2', label: 'POST /a', detail: 'shop', serviceId: 's1' }], databases: [{ id: 'd1', label: 'shop' }], actors: [{ id: 'w', label: 'World' }] },
    [`${P}/connections`]: [{ id: 'cn_1', from: { type: 'actor', id: 'w' }, to: { type: 'endpoint', id: 'e1' } }, { id: 'cn_2', from: { type: 'endpoint', id: 'e1' }, to: { type: 'database', id: 'd1' } }],
  };
  const transport = async (request: ApiRequest): Promise<unknown> => {
    if (request.method === 'GET') return structuredClone(lists[request.path] ?? []);
    seen.push(request);
    return request.path.endsWith('/grant-all') ? { created: 2, existing: 0, connections: [] } : { id: 'new', connection: { id: 'cn_3', ...(request.body as object) }, created: true, removed: 1 };
  };
  const genara = (...words: string[]) => run(['model', ...words, '--project', 'p']);

  beforeEach(() => {
    [seen, printed] = [[], ''];
    process.stdout.write = ((text: string) => ((printed += text), true)) as typeof process.stdout.write;
    setTransport(transport);
  });
  afterEach(() => {
    process.stdout.write = write;
  });

  it('connects with a whole service without --all, and takes the service as caller beside a database of its name', async () => {
    // World cannot reach the database shop, so the service is meant.
    await genara('connect', 'World', 'shop');
    expect(seen).toMatchObject([{ path: `${P}/connections/grant-all`, body: { from: { type: 'actor', id: 'w' }, serviceId: 's1' } }]);
    seen = [];
    await genara('connect', 'World', 'GET', '/a');
    expect(seen.map((request) => request.body)).toEqual([{ from: { type: 'actor', id: 'w' }, to: { type: 'endpoint', id: 'e1' } }]);
    seen = [];
    await genara('connect', 'shop', 'shop', 'read');
    expect(seen.map((request) => request.body)).toEqual(['e1', 'e2'].map((id) => ({ from: { type: 'endpoint', id }, to: { type: 'database', id: 'd1' }, access: 'read' })));
    expect(printed).toEndWith('connected shop with shop: 2 connections made, 0 there already\n');
  });

  it('takes away what stands between two ends', async () => {
    await genara('disconnect', 'shop', 'shop');
    expect(seen).toMatchObject([{ path: `${P}/connections/set-many`, body: { set: [], remove: ['cn_2'] } }]);
  });

  it('gives a new endpoint a name of its own, and leaves the one of a stored route', async () => {
    await applyModel(readLines({ add: ['endpoint shop GET /a 204', 'endpoint shop GET /b 204'].map(splitLine) }), 'p', transport);
    expect(seen.map(({ method, body }) => [method, (body as { name: string }).name])).toEqual([['PATCH', 'browse'], ['POST', 'get b 2']]);
    expect(JSON.stringify(seen)).not.toContain('nameIsMade');
  });

  it('runs disconnect and delete of a file last; what is gone already is unchanged', async () => {
    const model = readModelFile('m.yaml', 'delete:\n  - endpoint GET /a\n  - type Gone\ndisconnect: World shop\nadd:\n  - tool stripe\n');
    const changes = await applyModel(model, 'p', transport);
    expect(changes.map(({ action, name }) => `${action} ${name}`)).toEqual(['create stripe', 'disconnect World to shop', 'delete GET /a', 'unchanged Gone']);
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([`POST ${P}/external-tools`, `POST ${P}/connections/set-many`, `DELETE ${P}/services/s1/endpoints/e1`]);
  });

  it('deletes a thing with its connections, but not while something else uses it', async () => {
    const check = (type: string) => ({ canDelete: false, planHash: 'h1', references: [{ type, items: [{ label: 'x' }] }] });
    const send = (type: string) => async (request: ApiRequest) => (request.path.endsWith('/can-delete') ? check(type) : transport(request));
    const model = readModelFile('m.yaml', 'delete: endpoint GET /a\n');
    await applyModel(model, 'p', send('connection'));
    await applyModel(model, 'p', send('field'));
    expect(seen.map(({ method, query }) => [method, query])).toEqual([['DELETE', { cascade: true, plan: 'h1' }], ['DELETE', {}]]);
  });

  it('says which line of which file is wrong', () => {
    expect(() => readModelFile('m.yaml', 'add:\n  - endpoint GET a\n')).toThrow('m.yaml: add endpoint GET a: endpoint: the path "a" starts with no /');
    expect(() => readModelFile('m.yaml', 'connect:\n  - World\n')).toThrow('m.yaml: connect World: connect names only World');
  });

  it('sends the key of a variable and the time zone of a cron job, which lines and files may leave out', async () => {
    await applyModel(readModelFile('m.yaml', 'variables: [{name: KEY}]\ncron-jobs: [{name: nightly, schedule: 0 3 * * *}]\n'), 'p', transport);
    expect(seen.map((request) => request.body)).toEqual([{ key: 'KEY' }, { timezone: 'UTC', name: 'nightly', schedule: '0 3 * * *' }]);
  });
});

it('names the new word for one of before, and refuses a word that is none', async () => {
  const write = process.stderr.write;
  let printed = '';
  process.stderr.write = ((text: string) => ((printed += text), true)) as typeof process.stderr.write;
  try {
    await run(['model', 'link', 'World', 'orders']);
    await run(['model', 'widgets']);
  } finally {
    process.stderr.write = write;
    process.exitCode = 0;
  }
  expect(printed).toContain("unknown command 'link'");
  expect(printed).toContain('Now: `genara model connect <caller> <callee>`.');
  expect(printed).toContain("unknown command 'widgets'");
});

it('quotes the examples as a shell needs them', () => {
  expect(quoteFields('type Payment amount:INTEGER min=1  method:STRING  tags:STRING[]?')).toBe("type Payment 'amount:INTEGER min=1' method:STRING 'tags:STRING[]?'");
  expect(quoteFields('service orders /')).toBe('service orders /');
});
