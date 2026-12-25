import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-databases-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Access = { serviceId: string; level: string; workflows: { id: string; name: string }[] };
type Database = { id: string; name: string; kind: string; engine?: string; validation?: string; tables?: number; collections?: number; access: Access[] };
type Table = { id: string; databaseId: string; name: string; description: string | null; columns: { id: string; name: string; description?: string }[]; foreignKeys: { targetTableId: string }[]; indexes: unknown[] };
type Collection = { id: string; databaseId: string; name: string; timestamps: boolean; fields: { name: string; reference?: unknown }[] };
type Check = { canDelete: boolean; planHash: string; references: { type: string; label?: string; items: { id?: string; label: string }[] }[]; kept?: { type: string }[] };
type Feed = { entityType: string; action: string }[];

let projectId = '';
let slug = '';
let relational = '';
let documents = '';

const path = (area: string) => `project/${slug}/${area}`;
const restore = (type: string, id: string, version: number) => call('POST', `history/${projectId}/history/${type}/${id}/restore`, { version });
const feedOf = async (id: string) => bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${id}`));
const keyColumn = (id = 'c-id') => ({ id, name: 'id', type: 'uuid', primaryKey: true });
const tableBody = (name: string, extra: Record<string, unknown> = {}) => ({ databaseId: relational, name, columns: [keyColumn(), { id: 'c-name', name: 'title', type: 'text' }], foreignKeys: [], ...extra });
const collectionBody = (name: string, extra: Record<string, unknown> = {}) => ({ databaseId: documents, name, timestamps: true, fields: [{ name: 'title', type: 'string' }], indexes: [], ...extra });

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Data');
  projectId = project.id;
  slug = project.slug;
  relational = bodyOf<Database>(await call('POST', path('databases'), { name: 'main', kind: 'relational' })).id;
  documents = bodyOf<Database>(await call('POST', path('databases'), { name: 'docs', kind: 'collection' })).id;
});

describe('database routes', () => {
  it('creates a relational and a document database with the engine of its kind, and counts the content', async () => {
    const list = bodyOf<Database[]>(await call('GET', path('databases')));
    expect(list.find((row) => row.id === relational)).toMatchObject({ kind: 'relational', engine: 'postgresql', tables: 0, access: [] });
    expect(list.find((row) => row.id === documents)).toMatchObject({ kind: 'collection', engine: 'mongodb', validation: 'strict', collections: 0 });
    await call('POST', path('tables'), tableBody('counted'));
    expect(bodyOf<Database>(await call('GET', `${path('databases')}/${relational}`)).tables).toBe(1);
    const keyValue = bodyOf<Database>(await call('POST', path('databases'), { name: 'cache', kind: 'keyvalue' }));
    expect(keyValue).toMatchObject({ kind: 'keyvalue' });
    expect(keyValue.engine).toBeUndefined();
  });

  it('reads a legacy engine as its kind and refuses sqlite or a contradicting engine with the way to the meant engine (benchmark)', async () => {
    expect(bodyOf<Database>(await call('POST', path('databases'), { name: 'legacy-docs', engine: 'mongodb' }))).toMatchObject({ kind: 'collection', engine: 'mongodb' });
    expect(bodyOf<Database>(await call('POST', path('databases'), { name: 'legacy-rel', kind: 'relational', engine: 'postgresql' }))).toMatchObject({ kind: 'relational', engine: 'postgresql' });
    const sqlite = await call('POST', path('databases'), { name: 'lite', kind: 'relational', engine: 'sqlite' });
    expect(sqlite.status).toBe(400);
    expect(sqlite.body).toMatchObject({ code: 'ERR_DATABASE_ENGINE_INVALID', details: [{ field: 'engine', params: { reason: expect.stringContaining('give --kind relational and enable genara/sqlite or genara/postgresql') } }] });
    const contradicting = await call('POST', path('databases'), { name: 'mixed', kind: 'relational', engine: 'mongodb' });
    expect(contradicting.body).toMatchObject({ code: 'ERR_DATABASE_ENGINE_INVALID', details: [{ params: { reason: 'engine mongodb is no relational database; leave --engine out, --kind says what the database holds' } }] });
    expect((await call('GET', path('databases'))).body).not.toContainEqual(expect.objectContaining({ name: 'lite' }));
  });

  it('updates name, description and validation, and refuses a bad name, an option of the wrong kind and a taken name', async () => {
    const row = bodyOf<Database>(await call('POST', path('databases'), { name: 'scratch', kind: 'collection', validation: 'warn' }));
    expect(row.validation).toBe('warn');
    expect(bodyOf<Database>(await call('PATCH', `${path('databases')}/${row.id}`, { name: 'scratch2', description: 'tmp', validation: 'off' }))).toMatchObject({ name: 'scratch2', validation: 'off' });
    expect((await call('PATCH', `${path('databases')}/${relational}`, { validation: 'off' })).body).toMatchObject({ code: 'ERR_DATABASE_OPTION_INVALID' });
    expect((await call('POST', path('databases'), { name: 'main' })).body).toMatchObject({ code: 'ERR_DATABASE_NAME_TAKEN' });
    expect((await call('POST', path('databases'), { name: 'not valid!' })).body).toMatchObject({ code: 'ERR_RESOURCE_NAME_INVALID' });
    expect((await call('POST', path('databases'), { name: 'plain', validation: 'off' })).body).toMatchObject({ code: 'ERR_DATABASE_OPTION_INVALID' });
    expect((await call('GET', `${path('databases')}/missing`)).body).toEqual({ code: 'ERR_DATABASE_NOT_FOUND' });
  });

  it('links a service to a database as a workflow arrow, lists it as access, sets the level and takes it away again (benchmark)', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'app' }));
    await call('POST', `project/${slug}/services/${service.id}/endpoints`, { name: 'Ping', method: 'GET', path: '/ping' });
    const db = bodyOf<Database>(await call('POST', path('databases'), { name: 'library', kind: 'relational' }));
    const accessOf = async () => bodyOf<Database>(await call('GET', `${path('databases')}/${db.id}`)).access;

    const linked = await call('POST', `${path('databases')}/${db.id}/links`, { serviceId: service.id, access: 'read' });
    expect(linked.status).toBe(201);
    const { workflowId } = bodyOf<{ workflowId: string }>(linked);
    expect(await accessOf()).toEqual([{ serviceId: service.id, level: 'read', workflows: [{ id: workflowId, name: 'Accesses of app' }] }]);
    expect(bodyOf<Database[]>(await call('GET', path('databases'))).find((row) => row.id === db.id)?.access).toHaveLength(1);

    expect((await call('POST', `${path('databases')}/${db.id}/links`, { serviceId: service.id })).status).toBe(201);
    expect(await accessOf()).toEqual([{ serviceId: service.id, level: 'readwrite', workflows: [{ id: workflowId, name: 'Accesses of app' }] }]);

    expect((await call('DELETE', `${path('databases')}/${db.id}/links/${service.id}`)).status).toBe(204);
    expect(await accessOf()).toEqual([]);
    expect((await call('DELETE', `${path('databases')}/${db.id}`)).status).toBe(200);
  });

  it('refuses a link to an unknown database or service, a service without a way to call and an unknown level', async () => {
    const bare = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'bare' }));
    expect((await call('POST', `${path('databases')}/missing/links`, { serviceId: bare.id })).body).toEqual({ code: 'ERR_DATABASE_NOT_FOUND' });
    expect((await call('POST', `${path('databases')}/${relational}/links`, { serviceId: 'missing' })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    const noEndpoint = await call('POST', `${path('databases')}/${relational}/links`, { serviceId: bare.id });
    expect(noEndpoint.status).toBe(422);
    expect(noEndpoint.body).toMatchObject({ code: 'ERR_SERVICE_HAS_NO_ENDPOINT' });
    expect((await call('POST', `${path('databases')}/${relational}/links`, { serviceId: bare.id, access: 'write' })).status).toBe(400);
    expect((await call('POST', `${path('databases')}/${relational}/links`, {})).status).toBe(400);
    expect((await call('DELETE', `${path('databases')}/${relational}/links/missing`)).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    expect(bodyOf<Database>(await call('GET', `${path('databases')}/${relational}`)).access).toEqual([]);
  });

  it('blocks the delete of a database with content and cascades on the plan, with history for every entity', async () => {
    const db = bodyOf<Database>(await call('POST', path('databases'), { name: 'doomed', kind: 'relational' }));
    const inside = bodyOf<Table>(await call('POST', path('tables'), tableBody('inner', { databaseId: db.id })));
    const outside = bodyOf<Table>(await call('POST', path('tables'), tableBody('outer', { columns: [keyColumn('o-id'), { id: 'o-fk', name: 'inner_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['o-fk'], targetTableId: inside.id, targetColumnIds: ['c-id'] }] })));
    expect(outside.foreignKeys).toHaveLength(1);
    const check = bodyOf<Check>(await call('GET', `${path('databases')}/${db.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['table', 'foreign-key']);
    expect((await call('DELETE', `${path('databases')}/${db.id}`)).body).toMatchObject({ code: 'ERR_DATABASE_IN_USE' });
    expect((await call('DELETE', `${path('databases')}/${db.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await call('DELETE', `${path('databases')}/${db.id}`, {}, 'cascade=true&plan=stale')).status).toBe(409);
    expect((await call('DELETE', `${path('databases')}/${db.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `${path('tables')}/${inside.id}`)).status).toBe(404);
    expect(bodyOf<Table>(await call('GET', `${path('tables')}/${outside.id}`)).foreignKeys).toHaveLength(0);
    expect((await feedOf(inside.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
    expect((await feedOf(outside.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'UPDATED']);
    expect((await feedOf(db.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
  });

  it('deletes an empty database, restores an earlier version and brings a deleted one back', async () => {
    const db = bodyOf<Database>(await call('POST', path('databases'), { name: 'lonely', description: 'old' }));
    await call('PATCH', `${path('databases')}/${db.id}`, { name: 'lonely2', description: 'new' });
    expect((await restore('DATABASE', db.id, 1)).status).toBe(200);
    expect(bodyOf<Database>(await call('GET', `${path('databases')}/${db.id}`))).toMatchObject({ name: 'lonely' });
    expect((await call('DELETE', `${path('databases')}/${db.id}`)).status).toBe(200);
    expect((await restore('DATABASE', db.id, 1)).status).toBe(200);
    expect((await call('GET', `${path('databases')}/${db.id}`)).status).toBe(200);
    expect((await call('POST', path('databases'), { name: 'taker' })).status).toBe(201);
  });
});

describe('table routes', () => {
  it('creates, reads, replaces and deletes a table, and keeps a column description the body leaves out', async () => {
    const made = await call('POST', path('tables'), tableBody('orders', { description: 'Orders', columns: [keyColumn(), { id: 'c-name', name: 'title', type: 'text', description: 'The title' }] }));
    expect(made.status).toBe(201);
    const table = bodyOf<Table>(made);
    expect(table).toMatchObject({ name: 'orders', databaseId: relational, indexes: [] });
    expect(bodyOf<Table[]>(await call('GET', path('tables'))).map((row) => row.id)).toContain(table.id);
    const replaced = bodyOf<Table>(await call('PUT', `${path('tables')}/${table.id}`, { name: 'orders2', columns: [keyColumn(), { id: 'c-name', name: 'title', type: 'text' }, { id: 'c-n', name: 'qty', type: 'integer' }], indexes: [{ unique: true, columns: [{ columnId: 'c-n' }] }] }));
    expect(replaced.name).toBe('orders2');
    expect(replaced.columns.find((column) => column.id === 'c-name')?.description).toBe('The title');
    expect(replaced.indexes).toHaveLength(1);
    const cleared = bodyOf<Table>(await call('PUT', `${path('tables')}/${table.id}`, { columns: [keyColumn(), { id: 'c-name', name: 'title', type: 'text', description: null }], indexes: [] }));
    expect(cleared.columns.find((column) => column.id === 'c-name')?.description).toBeUndefined();
    expect((await call('DELETE', `${path('tables')}/${table.id}`)).status).toBe(200);
    expect((await call('GET', `${path('tables')}/${table.id}`)).body).toEqual({ code: 'ERR_TABLE_NOT_FOUND' });
  });

  it('creates a table without foreign keys when the body leaves them out, and a replace without them keeps them (benchmark)', async () => {
    const { foreignKeys: _left, ...body } = tableBody('books');
    const made = await call('POST', path('tables'), body);
    expect(made.status).toBe(201);
    const table = bodyOf<Table>(made);
    expect(table.foreignKeys).toEqual([]);
    const pointing = bodyOf<Table>(await call('POST', path('tables'), tableBody('loans', { columns: [keyColumn('l-id'), { id: 'l-book', name: 'book_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['l-book'], targetTableId: table.id, targetColumnIds: ['c-id'] }] })));
    expect(bodyOf<Table>(await call('PUT', `${path('tables')}/${pointing.id}`, { name: 'loans2' })).foreignKeys).toHaveLength(1);
    await call('DELETE', `${path('tables')}/${pointing.id}`);
    await call('DELETE', `${path('tables')}/${table.id}`);
  });

  it('refuses a taken name, a missing key, an index on a dropped column, a bad identifier and an unknown database', async () => {
    await call('POST', path('tables'), tableBody('dup'));
    expect((await call('POST', path('tables'), tableBody('dup'))).body).toMatchObject({ code: 'ERR_TABLE_NAME_TAKEN' });
    const noKey = await call('POST', path('tables'), tableBody('nokey', { columns: [{ id: 'c1', name: 'title', type: 'text' }] }));
    expect(noKey.status).toBe(400);
    expect(noKey.body).toMatchObject({ code: 'ERR_TABLE_INVALID' });
    expect(noKey.body).toMatchObject({ details: [{ field: 'columns', code: 'ERR_TABLE_INVALID', params: { reason: 'A table needs a primary key of at least one column' } }] });
    expect((await call('POST', path('tables'), tableBody('Bad-Name'))).body).toMatchObject({ code: 'ERR_TABLE_INVALID' });
    expect((await call('POST', path('tables'), tableBody('nodb', { databaseId: 'missing' }))).body).toEqual({ code: 'ERR_DATABASE_NOT_FOUND' });
    expect((await call('POST', path('tables'), tableBody('indb', { databaseId: documents }))).status).toBe(400);
    const table = bodyOf<Table>(await call('POST', path('tables'), tableBody('indexed', { columns: [keyColumn(), { id: 'c-x', name: 'x', type: 'text' }], indexes: [{ unique: false, columns: [{ columnId: 'c-x' }] }] })));
    expect((await call('PUT', `${path('tables')}/${table.id}`, { columns: [keyColumn()] })).status).toBe(400);
    expect((await call('POST', path('tables'), tableBody('badfk', { foreignKeys: [{ columnIds: ['c-id'], targetTableId: 'missing', targetColumnIds: ['c-id'] }] }))).body).toEqual({ code: 'ERR_TABLE_NOT_FOUND' });
  });

  it('names a key a strict body does not know as the refused field (benchmark: a refusal without a reason)', async () => {
    const answer = await call('POST', path('data-types'), { name: 'Extra', colour: 'red' });
    expect(answer.status).toBe(400);
    expect((answer.body as { details: { field: string }[] }).details.map((detail) => detail.field)).toEqual(['colour']);
  });

  it('says per field why a table body is refused: the expected type, the allowed values (benchmark: columns without id)', async () => {
    const answer = await call('POST', path('tables'), { databaseId: relational, name: 'books', columns: [{ name: 'id', type: 'STRING', isPrimaryKey: true }], foreignKeys: [] });
    expect(answer.status).toBe(400);
    const details = (answer.body as { details: { field: string; code: string; params?: { reason?: string } }[] }).details;
    expect(details).toContainEqual({ field: 'columns.0.id', code: 'ERR_TABLE_INVALID', params: { reason: 'Invalid input: expected string, received undefined' } });
    expect(details.find((detail) => detail.field === 'columns.0.type')?.params?.reason).toStartWith('Invalid option: expected one of "text"|"uuid"');
  });

  it('blocks the delete of a table another table points at, and cuts that foreign key on the plan it saw', async () => {
    const target = bodyOf<Table>(await call('POST', path('tables'), tableBody('target')));
    const holder = bodyOf<Table>(await call('POST', path('tables'), tableBody('holder', { columns: [keyColumn('h-id'), { id: 'h-fk', name: 'target_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['h-fk'], targetTableId: target.id, targetColumnIds: ['c-id'] }] })));
    const check = bodyOf<Check>(await call('GET', `${path('tables')}/${target.id}/can-delete`));
    expect(check.references).toEqual([{ type: 'foreign-key', label: 'Tables with a foreign key to it', items: [{ id: holder.id, label: 'holder' }] }]);
    expect(check.kept?.map((group) => group.type)).toEqual(['database']);
    expect((await call('DELETE', `${path('tables')}/${target.id}`)).body).toMatchObject({ code: 'ERR_TABLE_REFERENCED' });
    expect((await call('DELETE', `${path('tables')}/${target.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await call('DELETE', `${path('tables')}/${target.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect(bodyOf<Table>(await call('GET', `${path('tables')}/${holder.id}`)).foreignKeys).toHaveLength(0);
    expect((await restore('TABLE', target.id, 1)).status).toBe(200);
    expect((await call('GET', `${path('tables')}/${target.id}`)).status).toBe(200);
  });

  it('restores an earlier version, refuses to delete a referenced table by restore, and reads design hints', async () => {
    const table = bodyOf<Table>(await call('POST', path('tables'), tableBody('versioned', { description: 'old' })));
    await call('PUT', `${path('tables')}/${table.id}`, { name: 'versioned2', description: 'new' });
    expect((await restore('TABLE', table.id, 1)).status).toBe(200);
    expect(bodyOf<Table>(await call('GET', `${path('tables')}/${table.id}`))).toMatchObject({ name: 'versioned', description: 'old' });
    expect((await feedOf(table.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'REVERTED', 'UPDATED']);
    await call('POST', path('tables'), tableBody('flags', { columns: [keyColumn('f-id'), { id: 'f-a', name: 'is_active', type: 'text' }] }));
    const hints = bodyOf<{ kind: string; column: string }[]>(await call('GET', `${path('tables')}/design-hints`));
    expect(hints).toContainEqual(expect.objectContaining({ kind: 'type-smell', column: 'is_active' }));
    const draft = bodyOf<{ kind: string }[]>(await call('POST', `${path('tables')}/design-hints`, { name: 'draft', columns: [{ id: 'd1', name: 'has_x', type: 'text' }], foreignKeys: [] }));
    expect(draft.map((hint) => hint.kind)).toEqual(['type-smell']);
  });
});

describe('collection routes', () => {
  it('creates, reads, replaces and deletes a collection', async () => {
    const made = await call('POST', path('collections'), collectionBody('articles', { description: 'Articles', indexes: [{ name: 'by_title', keys: [{ field: 'title', direction: 1 }], kind: 'normal' }] }));
    expect(made.status).toBe(201);
    const collection = bodyOf<Collection>(made);
    expect(collection).toMatchObject({ name: 'articles', databaseId: documents, timestamps: true });
    expect(bodyOf<Collection[]>(await call('GET', path('collections'))).map((row) => row.id)).toContain(collection.id);
    const replaced = bodyOf<Collection>(await call('PUT', `${path('collections')}/${collection.id}`, collectionBody('articles2', { timestamps: false, fields: [{ name: 'title', type: 'string' }, { name: 'views', type: 'number' }] })));
    expect(replaced).toMatchObject({ name: 'articles2', timestamps: false });
    expect(replaced.fields).toHaveLength(2);
    expect((await call('DELETE', `${path('collections')}/${collection.id}`)).status).toBe(200);
    expect((await call('GET', `${path('collections')}/${collection.id}`)).body).toEqual({ code: 'ERR_COLLECTION_NOT_FOUND' });
  });

  it('refuses a taken name, a bad name, an index on a missing field, a relational database and an unknown database', async () => {
    await call('POST', path('collections'), collectionBody('unique'));
    expect((await call('POST', path('collections'), collectionBody('unique'))).body).toMatchObject({ code: 'ERR_COLLECTION_NAME_TAKEN' });
    expect((await call('POST', path('collections'), collectionBody('Bad'))).body).toMatchObject({ code: 'ERR_COLLECTION_INVALID' });
    const index = await call('POST', path('collections'), collectionBody('idx', { indexes: [{ name: 'i', keys: [{ field: 'nope', direction: 1 }], kind: 'normal' }] }));
    expect(index.body).toMatchObject({ code: 'ERR_COLLECTION_INVALID' });
    expect((await call('POST', path('collections'), collectionBody('onrel', { databaseId: relational }))).status).toBe(400);
    expect((await call('POST', path('collections'), collectionBody('nodb', { databaseId: 'missing' }))).body).toEqual({ code: 'ERR_DATABASE_NOT_FOUND' });
    expect((await call('POST', path('collections'), collectionBody('notype', { dataTypeId: 'missing' }))).body).toEqual({ code: 'ERR_DATA_TYPE_NOT_FOUND' });
  });

  it('blocks the delete of a referenced collection, cuts the reference on the plan, and restores', async () => {
    const target = bodyOf<Collection>(await call('POST', path('collections'), collectionBody('authors')));
    const holder = bodyOf<Collection>(await call('POST', path('collections'), collectionBody('books', { fields: [{ name: 'title', type: 'string' }, { name: 'author', type: 'objectId', reference: { kind: 'collection', targetId: target.id } }] })));
    const check = bodyOf<Check>(await call('GET', `${path('collections')}/${target.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['collection']);
    expect((await call('DELETE', `${path('collections')}/${target.id}`)).body).toMatchObject({ code: 'ERR_COLLECTION_REFERENCED' });
    expect((await call('DELETE', `${path('collections')}/${target.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await call('DELETE', `${path('collections')}/${target.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect(bodyOf<Collection>(await call('GET', `${path('collections')}/${holder.id}`)).fields.find((field) => field.name === 'author')?.reference).toBeUndefined();
    expect((await feedOf(holder.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'UPDATED']);
    expect((await restore('COLLECTION', target.id, 1)).status).toBe(200);
    expect((await call('GET', `${path('collections')}/${target.id}`)).status).toBe(200);
    await call('PUT', `${path('collections')}/${target.id}`, collectionBody('authors2'));
    expect((await restore('COLLECTION', target.id, 1)).status).toBe(200);
    expect(bodyOf<Collection>(await call('GET', `${path('collections')}/${target.id}`)).name).toBe('authors');
    expect((await call('GET', `${path('collections')}/${holder.id}/can-delete`)).status).toBe(200);
  });
});
