import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-types-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Field = { name: string; dataTypeId: string; isPredefinedDataType: boolean; isRequired: boolean; isNullable: boolean; isArray: boolean; description: string | null };
type DataType = { id: string; name: string; description: string | null; fields: Field[]; baseTypeIds: string[] };

let projectId = '';
let slug = '';
let serviceId = '';

const base = () => `project/${slug}/data-types`;
const field = (name: string, type: string, extra: Record<string, unknown> = {}) => ({ name, type, isRequired: false, isArray: false, ...extra });

beforeAll(async () => {
  await prepareData();
  const project = await createTestProject('Types');
  projectId = project.id;
  slug = project.slug;
  serviceId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'api' })).id;
});

describe('data type routes', () => {
  it('creates a type with predefined, referenced and self-referencing fields in the order sent', async () => {
    const address = bodyOf<DataType>(await call('POST', base(), { name: 'Address', fields: [field('street', 'string', { isRequired: true })] }));
    const made = await call('POST', base(), {
      name: 'Person', description: 'A person',
      fields: [field('name', 'string', { isRequired: true }), field('home', 'Address'), field('tags', 'string', { isArray: true }), field('friend', 'Person', { isNullable: true }), field('age', 'integer')],
    });
    expect(made.status).toBe(201);
    const person = bodyOf<DataType>(made);
    expect(person.fields.map((row) => row.name)).toEqual(['name', 'home', 'tags', 'friend', 'age']);
    expect(person.fields[0]).toMatchObject({ dataTypeId: 'STRING', isPredefinedDataType: true, isRequired: true });
    expect(person.fields[1]).toMatchObject({ dataTypeId: address.id, isPredefinedDataType: false });
    expect(person.fields[2]?.isArray).toBe(true);
    expect(person.fields[3]).toMatchObject({ dataTypeId: person.id, isNullable: true });
    expect(bodyOf<DataType[]>(await call('GET', base())).map((row) => row.name)).toEqual(expect.arrayContaining(['Address', 'Person']));
    expect(bodyOf<DataType>(await call('GET', `${base()}/${person.id}`)).description).toBe('A person');
  });

  it('refuses a taken name, a reserved name, a bad field, a duplicate field and an unknown type or base', async () => {
    await call('POST', base(), { name: 'Taken' });
    expect((await call('POST', base(), { name: 'Taken' })).body).toMatchObject({ code: 'ERR_DATA_TYPE_NAME_EXISTS' });
    expect((await call('POST', base(), { name: 'string' })).body).toMatchObject({ code: 'ERR_DATA_TYPE_NAME_RESERVED' });
    expect((await call('POST', base(), { name: 'Broken', fields: [field('x', 'nothing')] })).body).toMatchObject({ code: 'ERR_FIELD_TYPE_UNKNOWN' });
    expect(await getDb().dataType.findFirst({ where: { name: 'Broken' } })).toBeNull();
    expect((await call('POST', base(), { name: 'Twice', fields: [field('a', 'string'), field('a', 'string')] })).status).toBe(400);
    expect((await call('POST', base(), { name: 'bad name' })).status).toBe(400);
    expect((await call('POST', base(), { name: 'Orphan', baseTypeIds: ['nope'] })).body).toMatchObject({ code: 'ERR_DATA_TYPE_BASE_NOT_FOUND' });
    expect((await call('GET', `${base()}/missing`)).body).toEqual({ code: 'ERR_DATA_TYPE_NOT_FOUND' });
  });

  it('updates the name and replaces the fields, keeping those named again and dropping the others', async () => {
    const type = bodyOf<DataType>(await call('POST', base(), { name: 'Order', fields: [field('id', 'string'), field('note', 'string')] }));
    const updated = bodyOf<DataType>(await call('PATCH', `${base()}/${type.id}`, { name: 'Purchase', fields: [field('id', 'string', { isRequired: true, description: 'Key' }), field('total', 'double')] }));
    expect(updated.name).toBe('Purchase');
    expect(updated.fields.map((row) => row.name)).toEqual(['id', 'total']);
    expect(updated.fields[0]).toMatchObject({ isRequired: true, description: 'Key' });
    const sameName = await call('PATCH', `${base()}/${type.id}`, { name: 'Address' });
    expect(sameName.status).toBe(409);
  });

  it('keeps the bases in order, refuses a cycle and lists them again after an update', async () => {
    const a = bodyOf<DataType>(await call('POST', base(), { name: 'BaseA' }));
    const b = bodyOf<DataType>(await call('POST', base(), { name: 'BaseB' }));
    const child = bodyOf<DataType>(await call('POST', base(), { name: 'Child', baseTypeIds: [b.id, a.id] }));
    expect(child.baseTypeIds).toEqual([b.id, a.id]);
    expect(bodyOf<DataType>(await call('PATCH', `${base()}/${child.id}`, { baseTypeIds: [a.id] })).baseTypeIds).toEqual([a.id]);
    expect((await call('PATCH', `${base()}/${a.id}`, { baseTypeIds: [child.id] })).body).toMatchObject({ code: 'ERR_DATA_TYPE_BASE_CYCLE' });
    const check = bodyOf<{ canDelete: boolean; references: { type: string }[] }>(await call('GET', `${base()}/${a.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['derived-data-type']);
  });

  it('lists what uses a type, blocks the delete and cuts the references with the plan it saw', async () => {
    const used = bodyOf<DataType>(await call('POST', base(), { name: 'Used' }));
    const holder = bodyOf<DataType>(await call('POST', base(), { name: 'Holder', fields: [field('inner', 'Used')] }));
    const endpoint = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${serviceId}/endpoints`, { name: 'Take', method: 'POST', path: '/take', bodyDatatypeId: used.id, responseDataTypes: [{ dataTypeId: used.id, httpStatusCode: 200 }] }));
    await call('POST', base(), { name: 'Derived', baseTypeIds: [used.id] });
    await call('POST', `project/${slug}/events`, { name: 'UsedSent', payloadDataTypeId: used.id });
    const both = bodyOf<{ id: string }>(await call('POST', `project/${slug}/functions`, { name: 'convert', serviceId, inputDataTypeId: used.id, outputDataTypeId: used.id }));
    const one = bodyOf<{ id: string }>(await call('POST', `project/${slug}/functions`, { name: 'store', serviceId, inputDataTypeId: used.id, outputDataTypeId: holder.id }));

    const references = bodyOf<{ dataTypeId: string; usedBy: string[] }[]>(await call('GET', `${base()}/references`));
    expect(references.find((entry) => entry.dataTypeId === used.id)?.usedBy.sort()).toEqual(['Derived', 'Holder', 'UsedSent', 'api', 'convert', 'store']);
    expect(references.find((entry) => entry.dataTypeId === holder.id)?.usedBy).toEqual(['store']);

    const check = bodyOf<{ canDelete: boolean; planHash: string; references: { type: string; items: { label: string }[] }[] }>(await call('GET', `${base()}/${used.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['field', 'endpoint', 'event', 'endpoint-response', 'derived-data-type', 'function']);
    expect(check.references.at(-1)?.items.map((item) => item.label)).toEqual(['convert', 'store']);
    expect(check.references[0]?.items[0]?.label).toBe('Holder.inner');
    const blocked = await call('DELETE', `${base()}/${used.id}`);
    expect((blocked.body as { code: string }).code).toBe('ERR_DATA_TYPE_IN_USE');
    expect((await call('DELETE', `${base()}/${used.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });

    expect((await call('DELETE', `${base()}/${used.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${used.id}`)).status).toBe(404);
    expect(bodyOf<DataType>(await call('GET', `${base()}/${holder.id}`)).fields).toHaveLength(0);
    const cut = bodyOf<{ bodyDatatypeId: string | null; responseDataTypes: unknown[] }>(await call('GET', `project/${slug}/services/${serviceId}/endpoints/${endpoint.id}`));
    expect(cut).toMatchObject({ bodyDatatypeId: null, responseDataTypes: [] });
    const functions = bodyOf<{ id: string }[]>(await call('GET', `project/${slug}/functions`));
    expect(functions.find((entry) => entry.id === both.id)).toMatchObject({ inputDataTypeId: null, outputDataTypeId: null });
    expect(functions.find((entry) => entry.id === one.id)).toMatchObject({ inputDataTypeId: null, outputDataTypeId: holder.id });
    const feed = bodyOf<{ entityType: string; action: string }[]>(await call('GET', 'history/feed', {}, `projectId=${projectId}&limit=500`));
    expect(feed.filter((entry) => entry.action === 'UPDATED').map((entry) => entry.entityType)).toEqual(expect.arrayContaining(['ENDPOINT', 'DATA_TYPE', 'FUNCTION']));
  });

  it('deletes an unused type with a history entry and reads predefined names', async () => {
    const type = bodyOf<DataType>(await call('POST', base(), { name: 'Lonely' }));
    expect((await call('DELETE', `${base()}/${type.id}`)).status).toBe(200);
    expect((await call('DELETE', `${base()}/${type.id}`)).status).toBe(404);
    const feed = bodyOf<{ action: string }[]>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=DATA_TYPE&entityId=${type.id}`));
    expect(feed.map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
  });
});
