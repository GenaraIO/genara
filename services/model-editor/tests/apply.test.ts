import type { Send } from '../src/apply';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';
import { CliError } from '../../../packages/core/src/errors';
import { expandShortForms } from '../../../packages/cli-kit/src/short-forms';
import { applyModel, readModelFile, type ApplyChange } from '../src/apply';
import { formatChanges } from '../src/setup';
import type { ApiRequest } from '../src/transport';

// A project in memory: one list per path, POST adds, PATCH changes; every write is recorded.
function fakeApi(lists: Record<string, { id: string; name: string }[]>) {
  const writes: ApiRequest[] = [];
  let next = 0;
  // Every end of a connection, as the server lists them; an endpoint is listed below its service, named or by id.
  const readPalette = () => {
    const services = lists[`${P}/services`] ?? [];
    const endpoints = services.flatMap((service) => [service.id, service.name].flatMap((key) => lists[`${P}/services/${key}/endpoints`] ?? []).map((row: any) => ({ id: row.id, label: `${row.method ?? 'GET'} ${row.path}`, detail: service.name, serviceId: service.id })));
    const functions = (lists[`${P}/functions`] ?? []).map((row: any) => ({ id: row.id, label: row.name, serviceId: services.find((service) => [service.id, service.name].includes(row.serviceId))?.id }));
    const named = (list: string) => (lists[`${P}/${list}`] ?? []).map((row) => ({ id: row.id, label: row.name }));
    return { services, endpoints, functions, databases: named('databases'), actors: [{ id: 'world', label: 'World' }, ...named('actors')] };
  };
  const send = async (request: ApiRequest): Promise<unknown> => {
    if (request.method === 'GET' && request.path === `${P}/flows/palette`) return readPalette();
    if (request.method === 'GET') return lists[request.path] ?? [];
    writes.push(request);
    if (request.method === 'POST') {
      const row = { ...(request.body as { name: string }), id: `id-${++next}` };
      (lists[request.path] ??= []).push(row);
      return row;
    }
    return {};
  };
  return { send, writes };
}

const P = '/project-service/shop';

describe('genara model apply', () => {
  it('reads YAML with keys in either spelling and fields in short', () => {
    const model = readModelFile('shop.yaml', "dataTypes:\n  - name: Order\n    fields: [id:STRING, 'tags:STRING[]?', {name: total, type: DOUBLE}]\n");
    expect(model['data-types']![0]!.fields).toEqual([
      { name: 'id', type: 'STRING', isRequired: true, isArray: false, isNullable: false, constraints: null, enumId: null },
      { name: 'tags', type: 'STRING', isRequired: false, isArray: true, isNullable: false, constraints: null, enumId: null },
      { isRequired: true, isArray: false, name: 'total', type: 'DOUBLE' },
    ]);
  });

  it('refuses an unknown resource, an entry without a name and two entries of one name', () => {
    expect(() => readModelFile('x.yaml', 'widgets:\n  - name: a\n')).toThrow('widgets is no resource of the model');
    expect(() => readModelFile('x.yaml', 'services:\n  - baseUrl: /a\n')).toThrow('has no name');
    expect(() => readModelFile('x.yaml', 'enums:\n  - name: Color\n  - name: Color\n')).toThrow('two entries of enums are named Color');
  });

  it('reads tables below their database and endpoints below their service like those at the top (benchmark)', () => {
    const nested = readModelFile('x.yaml', 'services:\n  - name: shop\n    endpoints: [{name: list, path: /a}]\ndatabases:\n  - name: main\n    services: [shop]\n    tables:\n      - {name: items, columns: [id:uuid pk]}\n  - {name: other, tables: }\ntables:\n  - {name: logs, database: other, columns: [id:uuid pk]}\n');
    expect(nested.services).toEqual([{ name: 'shop' }]);
    expect(nested.databases).toEqual([{ name: 'main', services: ['shop'] }, { name: 'other' }]);
    expect(nested.endpoints).toEqual([{ service: 'shop', name: 'list', path: '/a' }]);
    expect(nested.tables).toEqual([{ name: 'logs', databaseId: 'other', columns: ['id:uuid pk'] }, { name: 'items', databaseId: 'main', columns: ['id:uuid pk'] }]);
    expect(() => readModelFile('x.yaml', 'databases:\n  - {name: main, tables: {name: items}}\n')).toThrow('x.yaml: tables of main must be a list of entries');
  });

  it('takes the style of a plugin in the two keys of the specification (benchmark)', () => {
    const read = (keys: string) => readModelFile('x.yaml', `data-types:\n  - {name: Order, ${keys}}\n`)['data-types'];
    const zod = [{ name: 'Order', declaration: { kind: 'plugin', style: 'zod', pluginId: 'genara/zod' } }];
    expect(read('declarationStyle: zod, declarationStylePlugin: genara/zod')).toEqual(zod);
    expect(read('declarationStylePlugin: genara/zod')).toEqual(zod);
    expect(read('declarationStyle: interface')).toEqual([{ name: 'Order', declarationStyle: 'interface' }]);
  });

  it('refuses a key that nothing reads instead of dropping it', () => {
    expect(() => readModelFile('x.yaml', 'services:\n  - {name: shop, databases: [main]}\n')).toThrow('x.yaml: services shop: unknown key databases');
    expect(() => readModelFile('x.yaml', 'tables:\n  - {name: items, colums: []}\n')).toThrow('unknown key colums');
  });

  it('changes what exists by name, creates the rest, services before what belongs to them', async () => {
    const api = fakeApi({ [`${P}/services`]: [{ id: 's1', name: 'orders' }] });
    const model = readModelFile('shop.yaml', 'endpoints:\n  - {service: billing, name: Pay, method: POST, path: /pay}\nservices:\n  - {name: orders, baseUrl: /orders}\n  - {name: billing}\n');
    const changes = await applyModel(model, 'shop', api.send);
    expect(changes).toEqual([
      { action: 'update', resource: 'services', name: 'orders' },
      { action: 'create', resource: 'services', name: 'billing' },
      { action: 'create', resource: 'endpoints', name: 'Pay' },
    ]);
    expect(api.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`PATCH ${P}/services/s1`, `POST ${P}/services`, `POST ${P}/services/billing/endpoints`]);
    // The service goes into the path, not into the body.
    expect(api.writes[2]!.body).toEqual({ name: 'Pay', method: 'POST', path: '/pay' });
  });

  it('tells what stayed the same from what changed, by the content the lists show (festival benchmark)', async () => {
    const lists: Record<string, any[]> = {
      [`${P}/services`]: [{ id: 's1', name: 'shop', baseUrl: '/', updatedAt: 1 }],
      [`${P}/data-types`]: [{ id: 'd1', name: 'Order', fields: [{ id: 'f1', name: 'id' }], updatedAt: 1 }, { id: 'd2', name: 'Basket', fields: [{ id: 'f2', name: 'id' }] }],
      [`${P}/databases`]: [{ id: 'b1', name: 'main', access: [{ serviceId: 's1' }], tables: 1 }, { id: 'b2', name: 'logs', access: [] }],
      [`${P}/connections`]: [{ id: 'cn_1', from: { type: 'endpoint', id: 'e1' }, to: { type: 'database', id: 'b1' }, flows: [] }],
      [`${P}/flows/palette`]: { services: [{ id: 's1', name: 'shop' }], endpoints: [{ id: 'e1', label: 'GET /a', detail: 'shop', serviceId: 's1' }], databases: [{ id: 'b1', label: 'main' }, { id: 'b2', label: 'logs' }] } as never,
      // This list does not show the values, so nothing can be said about them.
      [`${P}/enums`]: [{ id: 'e1', name: 'Color' }],
    };
    const send = async ({ method, path, body }: ApiRequest): Promise<unknown> => {
      if (method === 'GET') return structuredClone(lists[path] ?? []);
      const [, base, id] = /^(.*)\/([^/]+)$/.exec(path)!;
      // A write sets the time and the ids of the fields anew.
      lists[base!] = (lists[base!] ?? []).map((row) => (row.id === id ? { ...row, ...(body as object), ...(row.fields ? { fields: (body as any).fields.map(({ name }: any) => ({ id: `new-${name}`, name })) } : {}), updatedAt: 2 } : row));
      return {};
    };
    const model = readModelFile('shop.yaml', "services:\n  - {name: shop, baseUrl: /}\nenums:\n  - {name: Color, values: [red]}\ndata-types:\n  - {name: Order, fields: [id:STRING]}\n  - {name: Basket, fields: [id:STRING, note:STRING]}\ndatabases:\n  - {name: main, services: [shop]}\n  - {name: logs, services: [shop]}\n");
    const changes = await applyModel(model, 'shop', send);
    expect(changes.map((change) => `${change.action} ${change.name}`)).toEqual(['unchanged shop', 'update Color', 'unchanged Order', 'update Basket', 'unchanged main', 'unchanged logs', 'unchanged 1 endpoint or function of shop to main', 'connect 1 endpoint or function of shop to logs']);
  });

  it('removes the index and the reference a table no longer lists, and says so (benchmark)', async () => {
    const columns = [{ id: 'c1', name: 'id' }, { id: 'c2', name: 'email' }, { id: 'c3', name: 'shop_id' }];
    let row: any = { id: 't1', name: 'members', columns, indexes: [{ unique: true, columns: [{ columnId: 'c2' }] }], foreignKeys: [{ columnIds: ['c3'], targetTableId: 't2', targetColumnIds: ['x'] }] };
    const send = async ({ method, path, body }: ApiRequest): Promise<unknown> => {
      if (method !== 'GET') row = { ...row, ...(body as object), columns };
      return path.startsWith(`${P}/tables`) ? [structuredClone(row)] : [{ id: 'b1', name: 'main' }];
    };
    const apply = async (text: string) => applyModel(readModelFile('x.yaml', `tables:\n  - {name: members, ${text}}\n`), 'shop', send);
    // Without columns the file says nothing about the parts of the table.
    expect((await apply('description: people'))[0]!.removed).toBeUndefined();
    const changes = await apply('columns: [id:uuid pk, email:text, shop_id:uuid]');
    expect(changes).toEqual([{ action: 'update', resource: 'tables', name: 'members', removed: ['unique index on email', 'reference of shop_id'] }]);
    expect(formatChanges(changes)).toEqual(['  updated        tables members', '  removed        members: unique index on email, which the file does not list', '  removed        members: reference of shop_id, which the file does not list']);
    expect(row).toMatchObject({ indexes: [], foreignKeys: [] });
  });

  it('creates a data type after the new ones it names, and types that name each other in two steps', async () => {
    const api = fakeApi({});
    const model = readModelFile('shop.yaml', "data-types:\n  - {name: Basket, fields: ['lines:Line[]', 'owner:Customer']}\n  - {name: Line, fields: [sku:STRING, basket:Basket]}\n  - {name: Customer, fields: [email:STRING]}\n");
    const changes = await applyModel(model, 'shop', api.send);
    expect(changes.map((change) => `${change.action} ${change.name}`)).toEqual(['create Customer', 'create Basket', 'create Line', 'update Basket']);
    expect((api.writes[1]!.body as { fields: unknown[] }).fields).toEqual([]);
  });

  it('writes nothing with --plan, also for the endpoints of a service the file creates', async () => {
    const api = fakeApi({});
    const model = readModelFile('shop.yaml', 'services:\n  - {name: billing}\nendpoints:\n  - {service: billing, name: Pay}\n');
    expect(await applyModel(model, 'shop', api.send, { plan: true })).toEqual([
      { action: 'create', resource: 'services', name: 'billing' },
      { action: 'create', resource: 'endpoints', name: 'Pay' },
    ]);
    expect(api.writes).toEqual([]);
  });

  it('names the entry of the file when the API refuses its write', async () => {
    const api = fakeApi({});
    const send = async (request: ApiRequest): Promise<unknown> => {
      if (request.method === 'POST') throw new CliError('usage', 'the input was refused: fields.0.isArray (400 ERR_VALIDATION: fields.0.isArray: Invalid input: expected boolean, received undefined)', 'See --help.');
      return api.send(request);
    };
    const model = readModelFile('shop.yaml', 'data-types:\n  - {name: Order, fields: [{name: id, type: STRING}]}\n');
    const refused = applyModel(model, 'shop', send);
    await expect(refused).rejects.toThrow('data-types Order: the input was refused: fields.0.isArray (400 ERR_VALIDATION: fields.0.isArray: Invalid input: expected boolean, received undefined)');
    await expect(refused).rejects.toMatchObject({ code: 'usage', hint: 'See --help.' });
  });

  it('gives an endpoint the one service there is, and refuses one that has a choice', async () => {
    const one = fakeApi({});
    await applyModel(readModelFile('x.yaml', 'services:\n  - {name: shop}\nendpoints:\n  - {name: List, path: /a}\n'), 'shop', one.send);
    expect(one.writes[1]!.path).toBe(`${P}/services/shop/endpoints`);
    const two = fakeApi({ [`${P}/services`]: [{ id: 's1', name: 'a' }, { id: 's2', name: 'b' }] });
    await expect(applyModel(readModelFile('x.yaml', 'endpoints:\n  - {name: List, path: /a}\n'), 'shop', two.send)).rejects.toThrow('endpoints List names no service');
  });

  it('says what a service is and lets the connections wait when endpoints name none of several', async () => {
    const api = fakeApi({});
    const file = 'services:\n  - {name: a}\n  - {name: b}\ndatabases:\n  - {name: shop, services: [a, b]}\nendpoints:\n  - {name: List, path: /a}\n  - {name: Get, path: /b, service: b}\n';
    const refused = await applyModel(readModelFile('x.yaml', file), 'shop', api.send).catch((error: CliError) => error);
    expect(refused).toMatchObject({ code: 'usage', hint: expect.stringContaining('A service is one program with a port of its own, for any number of resources.') });
    expect((refused as CliError).message).toBe('1 entry was refused, 5 applied:\n  - endpoints List names no service\n  waiting for what was refused above: databases shop to a');
    expect(api.writes.filter((write) => write.path.endsWith('/connections'))).toHaveLength(1);
  });

  it('writes a resource out as its table, data types and endpoints, also below its service', async () => {
    const api = fakeApi({});
    const file = 'services:\n  - name: shop\n    resources:\n      - {name: author, fields: [name:STRING unique], without: [update, delete]}\ndatabases:\n  - {name: main, services: [shop]}\nresources:\n  - name: article\n    fields:\n      - title: STRING min=1\n      - authorId: STRING ref=authors\n';
    const changes = await applyModel(readModelFile('x.yaml', file), 'shop', api.send);
    expect(changes.filter((change) => change.resource === 'tables').map((change) => change.name)).toEqual(['authors', 'articles']);
    expect(changes.filter((change) => change.resource === 'endpoints').map((change) => change.name)).toEqual(['create article', 'list articles', 'get article', 'update article', 'delete article', 'create author', 'list authors', 'get author']);
    expect(api.writes.filter((write) => write.path.endsWith('/endpoints')).every((write) => write.path === `${P}/services/shop/endpoints`)).toBe(true);
  });

  it('changes the endpoint of the same method and path when its name changed', async () => {
    const api = fakeApi({ [`${P}/services`]: [{ id: 's1', name: 'shop' }] });
    const path = `${P}/services/shop/endpoints`;
    const send = async (request: ApiRequest): Promise<unknown> => (request.method === 'GET' && request.path === path ? [{ id: 'e1', name: 'Old', method: 'GET', path: '/a' }] : api.send(request));
    await applyModel(readModelFile('x.yaml', 'endpoints:\n  - {name: New, path: /a}\n'), 'shop', send);
    expect(api.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`PATCH ${path}/e1`]);
  });

  it('adds an index to a table that is there and keeps those it has, once', async () => {
    const row = { id: 't1', name: 'loans', columns: [{ id: 'c1', name: 'id' }, { id: 'c2', name: 'book_id' }], indexes: [{ unique: true, columns: [{ columnId: 'c1' }] }] as { unique: boolean; columns: { columnId: string }[] }[] };
    const bodies: unknown[] = [];
    const send: Send = async ({ method, path, body }) => {
      if (method === 'GET') return path.endsWith('/tables') ? [structuredClone(row)] : [{ id: 'b1', name: 'one' }, { id: 'b2', name: 'two' }];
      bodies.push(body);
      return Object.assign(row, body);
    };
    const line = readModelFile('x.yaml', 'add:\n  - table loans index=book_id\n');
    await applyModel(line, 'shop', send);
    const both = [{ unique: true, columns: [{ columnId: 'c1' }] }, { unique: false, columns: [{ columnId: 'c2' }] }];
    expect(bodies).toEqual([{ indexes: both }]);
    await applyModel(line, 'shop', send);
    expect(row.indexes).toEqual(both);
    await expect(applyModel(readModelFile('x.yaml', 'add:\n  - table loans index=title\n'), 'shop', send)).rejects.toThrow('the table has no column title');
    await expect(applyModel(readModelFile('x.yaml', 'add:\n  - table authors index=name\n'), 'shop', send)).rejects.toThrow('there is no table authors');
  });

  it('adds the index of a line to the table a resource of the file makes', () => {
    const { tables } = readModelFile('x.yaml', 'add:\n  - table loans index=book_id\n  - resource loan bookId:STRING ref=books  note:STRING?\n  - table loans unique=book_id,note\n');
    expect(tables).toHaveLength(1);
    expect(tables![0]).toMatchObject({ name: 'loans', columns: ['id:uuid pk', 'book_id:uuid ref=books', 'note:text?'], indexes: [{ unique: false, columns: ['book_id'] }, { unique: true, columns: ['book_id', 'note'] }] });
    expect(tables![0]).not.toHaveProperty('addsIndexes');
  });

  it('creates a table after those it refers to, tables that refer to each other in two steps, and connects the database last', async () => {
    const api = fakeApi({});
    const file = 'tables:\n  - {name: loans, columns: [id:uuid pk, book_id:uuid ref=books]}\n  - {name: books, columns: [id:uuid pk]}\n  - {name: people, columns: [id:uuid pk, boss_id:uuid? ref=people]}\ndatabases:\n  - {name: library, services: [api]}\nservices:\n  - {name: api}\nendpoints:\n  - {name: List, path: /a}\n';
    const changes = await applyModel(readModelFile('x.yaml', file), 'shop', api.send);
    expect(changes.map((change) => `${change.action} ${change.name}`)).toEqual(['create api', 'create library', 'create books', 'create loans', 'create people', 'update people', 'create List', 'connect 1 endpoint or function of api to library']);
    expect(api.writes.find((write) => (write.body as { name?: string }).name === 'people')!.body).toEqual({ name: 'people', databaseId: 'library', columns: ['id:uuid pk', 'boss_id:uuid?'] });
    expect(api.writes.at(-1)).toEqual({ method: 'POST', path: `${P}/connections`, body: { from: { type: 'endpoint', id: 'id-6' }, to: { type: 'database', id: 'id-2' }, access: 'readwrite' } });
  });

  it('applies what it can and names every refused entry at the end', async () => {
    const api = fakeApi({});
    const send = async (request: ApiRequest): Promise<unknown> => {
      if (request.method === 'POST' && (request.body as { name: string }).name !== 'good') throw new CliError('usage', 'refused', 'See --help.');
      return api.send(request);
    };
    const refused = applyModel(readModelFile('x.yaml', 'services:\n  - {name: bad}\n  - {name: good}\n  - {name: worse}\n'), 'shop', send);
    await expect(refused).rejects.toThrow('2 entries were refused, 1 applied:\n  - services bad: refused\n  - services worse: refused');
    expect(api.writes.map((write) => (write.body as { name: string }).name)).toEqual(['good']);
  });

  it('lists what only waits for a refused entry apart from the refusals', async () => {
    const send = async (request: ApiRequest): Promise<unknown> => {
      if (request.method === 'GET') return [];
      throw new CliError('usage', request.path.endsWith('data-types') ? 'bad field' : 'no data type in this project');
    };
    const file = 'data-types:\n  - {name: Book, fields: [id:STRING]}\nendpoints:\n  - {name: List, service: shop, path: /a, response: "200 Book[]"}\n';
    const refused = applyModel(readModelFile('x.yaml', file), 'shop', send);
    await expect(refused).rejects.toThrow('1 entry was refused, 0 applied:\n  - data-types Book: bad field\n  waiting for what was refused above: endpoints List');
  });

  it('counts the connections of a refused database as waiting, not as a second refusal (benchmark)', async () => {
    const send = async (request: ApiRequest): Promise<unknown> => {
      if (request.method === 'GET') return [];
      if (request.path.endsWith('/databases')) throw new CliError('usage', 'bad name');
      return { id: 'x' };
    };
    const refused = applyModel(readModelFile('x.yaml', 'services:\n  - {name: shop}\ndatabases:\n  - {name: shop_db, services: [shop]}\n'), 'shop', send);
    await expect(refused).rejects.toThrow('1 entry was refused, 1 applied:\n  - databases shop_db: bad name\n  waiting for what was refused above: databases shop_db to shop');
  });

  it('reads a list type without quotes, and says which line needs quotes otherwise (benchmark)', () => {
    const file = 'data-types:\n  - {name: A, fields: [tags:STRING[]?, id:STRING, all:B[]]}\nendpoints:\n  - {name: list, method: GET, path: /a, response: 200 A[]}\n  - {name: more, path: /b, responses: [200 A[], 404]}\n';
    const model = readModelFile('x.yaml', file);
    expect((model['data-types']![0]!.fields as { name: string; isArray: boolean; isRequired: boolean }[]).map((field) => [field.name, field.isArray, field.isRequired])).toEqual([['tags', true, false], ['id', false, true], ['all', true, true]]);
    expect(model.endpoints!.map((endpoint) => endpoint.response ?? endpoint.responses)).toEqual(['200 A[]', ['200 A[]', 404]]);
    const broken = 'data-types:\n  - {name: A, fields: [code:STRING pattern=^[A-Z]{2}$]}\n';
    expect(() => readModelFile('x.yaml', broken)).toThrow('- {name: A, fields: [code:STRING pattern=^[A-Z]{2}$]}');
  });

  it('takes a key with nothing below it as an empty list (benchmark)', () => {
    expect(readModelFile('x.yaml', 'enums:\nservices:\n  - name: shop\n')).toMatchObject({ enums: [], services: [{ name: 'shop' }] });
  });

  it('reads fields and columns with a space after the colon, references too', async () => {
    const model = readModelFile('model.yaml', 'tables:\n  - name: books\n    database: shop\n    columns:\n      - id: uuid pk\n      - author_id: uuid ref=authors\ndata-types:\n  - name: Sum\n    fields:\n      - sum: INTEGER\n      - tags: STRING[]?\n');
    expect(model.tables![0]!.columns).toEqual(['id:uuid pk', 'author_id:uuid ref=authors']);
    expect(model['data-types']![0]!.fields).toMatchObject([{ name: 'sum', type: 'INTEGER' }, { name: 'tags', type: 'STRING', isArray: true, isRequired: false }]);
  });

  it('applies the model file the skill shows', async () => {
    const skill = readFileSync(new URL('../../../skills/genara/SKILL.md', import.meta.url), 'utf8');
    // The first fenced yaml block, indented by the list it stands in.
    const yaml = /```yaml\n([\s\S]*?)```/.exec(skill)![1]!.replace(/<(\w+)>/g, 'my-$1');
    const tables = ['authors', 'articles'].map((name) => ({ id: `t-${name}`, name, columns: [{ id: 'id', name: 'id', primaryKey: true }] }));
    const api = fakeApi({});
    const changes = await applyModel(readModelFile('model.yaml', yaml), 'shop', async (request) => api.send(await expandShortForms(request, async () => tables)));
    expect(changes.filter((change) => change.action === 'connect').map((change) => change.name)).toEqual(['World to my-service', 'my-service to my-database']);
    expect(changes).toHaveLength(28);
    expect(api.writes.find((write) => (write.body as { name?: string }).name === 'articles')!.body).toMatchObject({ foreignKeys: [{ columnIds: ['author_id'], targetTableId: 't-authors', targetColumnIds: ['id'] }] });
    const written = JSON.stringify(api.writes);
    expect(written).toContain('"unique":true');
    expect(written).toContain('"queryParamDatatypeId":');
  });
});

describe('formatChanges', () => {
  const change = (resource: string, name: string): ApplyChange => ({ action: 'create', resource, name });

  it('gives few entries a line each, and many a line per kind with every name', () => {
    expect(formatChanges([change('services', 'shop')], true)).toEqual(['  would create   services shop']);
    // A plan compares nothing, so it does not claim a change.
    expect(formatChanges([{ ...change('services', 'shop'), action: 'update' }], true)).toEqual(['  there already  services shop']);
    const names = Array.from({ length: 10 }, (_, index) => `T${index}`);
    expect(formatChanges([change('services', 'shop'), ...names.map((name) => change('data-types', name))])).toEqual(['  created        services shop', `  created        data-types ${names.join(', ')}`]);
  });
});

describe('the connections of a model file', () => {
  const FILE = `services:
  - {name: shop, callers: [World], flow: shop}
databases:
  - {name: main, services: [shop]}
endpoints:
  - {name: list, path: /a}
  - {name: add, method: POST, path: /a, callers: ['GET /b'], flow: adding}
  - {name: hidden, path: /b, callers: []}
functions:
  - {name: charge, input: Card, callers: ['POST /a']}
connections:
  - {from: charge, to: main, access: read}
`;
  const bodiesOf = (writes: ApiRequest[], list: string) => writes.filter((write) => write.path === `${P}/${list}`).map((write) => write.body as any);

  it('lets the callers in, connects what a service has with its database, and draws each on its flow', async () => {
    const api = fakeApi({});
    const changes = await applyModel(readModelFile('x.yaml', FILE), 'shop', api.send);
    expect(changes.filter((change) => change.resource === 'connections').map((change) => change.name)).toEqual(['World to 1 endpoint of shop', 'GET /b to 1 endpoint of shop', 'POST /a to charge', '4 endpoints and functions of shop to main', 'charge to main']);
    expect(bodiesOf(api.writes, 'flows')).toEqual([{ name: 'shop' }, { name: 'adding' }]);
    expect(bodiesOf(api.writes, 'connections').filter((body) => body.from.type === 'actor')).toHaveLength(1);
    expect(bodiesOf(api.writes, 'functions')[0]).toEqual({ name: 'charge', serviceId: 'shop', inputDataTypeId: 'Card' });
    expect(JSON.stringify(api.writes.filter((write) => !write.path.endsWith('/connections')))).not.toContain('callers');
  });

  it('writes no connection a second time', async () => {
    const lists = {};
    await applyModel(readModelFile('x.yaml', FILE), 'shop', fakeApi(lists).send);
    // The server lists the flows of a connection by name.
    for (const row of (lists as any)[`${P}/connections`]) row.flows = (lists as any)[`${P}/flows`].filter((flow: any) => flow.id === row.flowId);
    const again = fakeApi(lists);
    const changes = await applyModel(readModelFile('x.yaml', FILE), 'shop', again.send);
    expect(changes.filter((change) => change.resource === 'connections').every((change) => change.action === 'unchanged')).toBe(true);
    expect(bodiesOf(again.writes, 'connections')).toEqual([]);
  });

  it('writes none with --plan, and refuses a caller nobody knows and a connection without two ends', async () => {
    const api = fakeApi({});
    const changes = await applyModel(readModelFile('x.yaml', FILE), 'shop', api.send, { plan: true });
    expect(changes.some((change) => change.action === 'connect')).toBe(true);
    expect(api.writes).toEqual([]);
    const file = 'services:\n  - {name: shop, callers: [editr]}\nactors:\n  - {name: editor}\nendpoints:\n  - {name: list, path: /a}\n';
    await expect(applyModel(readModelFile('x.yaml', file), 'shop', fakeApi({}).send)).rejects.toMatchObject({ message: 'callers editr of shop: nothing called "editr"', hint: expect.stringContaining('actor editor') });
    expect(() => readModelFile('x.yaml', 'connections:\n  - {from: a}\n')).toThrow('x.yaml: entry 1 of connections has no from and to');
  });
});

describe('functions and workloads', () => {
  it('writes functions flat with their service in the body, and a workload with its services', async () => {
    const api = fakeApi({
      [`${P}/services`]: [{ id: 's1', name: 'billing' }, { id: 's2', name: 'orders' }],
      [`${P}/functions`]: [{ id: 'f1', name: 'charge', serviceId: 's2' } as { id: string; name: string }, { id: 'f2', name: 'refund', serviceId: 's1' } as { id: string; name: string }],
    });
    const model = readModelFile('shop.yaml', 'functions:\n  - {service: billing, name: charge, outputDataTypeId: Invoice}\n  - {service: billing, name: refund}\nworkloads:\n  - {name: shop, services: [billing, orders]}\n');
    const changes = await applyModel(model, 'shop', api.send);
    // orders has a charge of its own: billing's is new.
    expect(changes.map((change) => `${change.action} ${change.resource} ${change.name}`)).toEqual(['create workloads shop', 'create functions charge', 'update functions refund']);
    expect(api.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`POST ${P}/workloads`, `POST ${P}/functions`, `PATCH ${P}/functions/f2`]);
    expect(api.writes[0]!.body).toEqual({ name: 'shop', serviceIds: ['billing', 'orders'] });
    expect(api.writes[1]!.body).toEqual({ name: 'charge', outputDataTypeId: 'Invoice', serviceId: 'billing' });
  });
});
