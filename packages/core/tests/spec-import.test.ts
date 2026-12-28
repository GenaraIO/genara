import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-import-'));
useDataDir(dir);

const { prepareData } = await import('../src/server/data');
const { importProjectSpecification, renewIds } = await import('../src/spec/import');
const { buildProjectSpecificationFromDb } = await import('../src/spec/export');
const { migrateSpec } = await import('@genara-io/model');

// The repository's own model, as the last `genara run` left it: the largest specification at hand.
const original = JSON.parse(readFileSync(resolve(import.meta.dir, '../../../.genara/spec.json'), 'utf8'));
// The platform takes umlauts in names, the local name rule does not: the export would refuse them, so they are spelled out.
const spellOut = (text: string): string => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
for (const kind of ['workflows', 'processes', 'flows', 'functions']) for (const row of Object.values((original[kind] ?? {}) as Record<string, { name: string }>)) row.name = spellOut(row.name);
// What the import stores: a specification of an older major migrated, then every id renewed.
const migrated = migrateSpec(original).spec as typeof original;
const pick = (record: Record<string, Record<string, unknown>>, keys: string[], keep: (row: Record<string, unknown>) => boolean = () => true) =>
  Object.fromEntries(Object.entries(record ?? {}).filter(([, row]) => keep(row)).map(([id, row]) => [id, Object.fromEntries(keys.map((key) => [key, row[key] ?? null]))]));

// New ids that count, the same sequence for the expectation and for the import.
const counting = () => {
  let next = 0;
  return () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
};

test('a copy has ids of its own, and every reference follows them', () => {
  const copy = renewIds(original, counting());
  expect(copy.id).not.toBe(original.id);
  const oldIds = new Set([original.id, ...Object.keys(original.services), ...Object.keys(original.dataTypes).filter((id) => /^[0-9a-f-]{36}$/.test(id))]);
  expect(JSON.stringify(copy)).not.toMatch(new RegExp([...oldIds].join('|')));
  // Names and the shape stay; an endpoint names its service by the service's new id.
  const [endpoint] = Object.values(copy.endpoints as Record<string, { serviceId: string; name: string }>);
  expect(Object.keys(copy.services)).toContain(endpoint!.serviceId);
  expect(Object.values(copy.services as Record<string, { name: string }>).map((row) => row.name)).toEqual(Object.values(original.services as Record<string, { name: string }>).map((row) => row.name));
  // A plugin's registry id names its namespace, which is no entry of the project: it stays.
  expect((copy.plugins as { id: string }[]).map((plugin) => plugin.id)).toEqual((original.plugins as { id: string }[]).map((plugin) => plugin.id));
});

test('a specification comes back from the tables as it went in, under its new ids', async () => {
  await prepareData();
  const folder = join(dir, 'project');
  const expected = renewIds(migrated, counting());
  const project = await importProjectSpecification(original, { folder, newId: counting() });
  expect(project.id).toBe(expected.id);
  expect(JSON.parse(readFileSync(join(folder, '.genara', 'project.json'), 'utf8'))).toEqual({ projectId: expected.id, backend: 'local' });

  // As JSON, the way the export writes it: dates become strings.
  const back = JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(project.id)));
  expect(pick(back.services as never, ['name', 'baseUrl'])).toEqual(pick(expected.services, ['name', 'baseUrl']));
  expect(pick(back.endpoints as never, ['name', 'method', 'path', 'serviceId', 'bodyDatatypeId', 'queryParamDatatypeId'])).toEqual(pick(expected.endpoints, ['name', 'method', 'path', 'serviceId', 'bodyDatatypeId', 'queryParamDatatypeId']));
  const own = (row: Record<string, unknown>) => row.isPredefined !== true;
  expect(pick(back.dataTypes as never, ['name', 'description'], own)).toEqual(pick(expected.dataTypes, ['name', 'description'], own));
  const fieldKeys = ['name', 'parentDataTypeId', 'dataTypeId', 'isRequired', 'isArray', 'enumId', 'inheritedFrom'];
  expect(pick(back.fields as never, fieldKeys)).toEqual(pick(expected.fields, fieldKeys));
  for (const kind of ['tables', 'enums', 'flows', 'functions', 'connections', 'actors', 'workloads', 'cronJobs', 'externalTools', 'databases', 'ruleSets', 'endpointResponseDataTypeAssociations']) {
    expect(Object.keys((back as never)[kind] ?? {}).sort()).toEqual(Object.keys(expected[kind] ?? {}).sort());
  }
  expect(back.flows).toEqual(expected.flows);
  // Absent access means readwrite: the tables keep only read.
  const ends = (record: Record<string, { from: unknown; to: unknown; access?: string }>) =>
    Object.fromEntries(Object.entries(record ?? {}).map(([id, row]) => [id, { from: row.from, to: row.to, access: row.access === 'read' ? 'read' : 'readwrite' }]));
  expect(ends(back.connections as never)).toEqual(ends(expected.connections));
  expect(pick(back.actors as never, ['name', 'identity'])).toEqual(pick(expected.actors, ['name', 'identity']));
  // What a plugin applies to is a set: the tables keep no order of it.
  const inOrder = (plugins: { appliesTo: { type: string; id: string }[] }[]) => plugins.map((plugin) => ({ ...plugin, appliesTo: plugin.appliesTo.map((element) => JSON.stringify(element)).sort() }));
  expect(inOrder(back.plugins)).toEqual(inOrder(expected.plugins));
}, 60_000);

test('a second import is a second copy, in a folder of its own', async () => {
  const again = await importProjectSpecification(original, { folder: join(dir, 'again') });
  expect(again.id).not.toBe(original.id);
  expect(existsSync(join(dir, 'again', '.genara', 'project.json'))).toBe(true);
  await expect(importProjectSpecification(original, { folder: join(dir, 'again') })).rejects.toThrow('belongs to project');
});

test('answers with a predefined type come back as they went in, and the relations of an older specification are left out', async () => {
  const at = '2026-12-01T00:00:00.000Z';
  const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
  const base = (n: number) => ({ id: id(n), projectId: id(0), createdAt: at, updatedAt: at });
  const text = { id: 'STRING', projectId: id(0), name: 'STRING', isPredefined: true, createdAt: at, updatedAt: at };
  const spec = {
    ...original,
    id: id(0), name: 'Shop', slug: 'answer-shop',
    ...Object.fromEntries(['variables', 'variableServiceAssociations', 'derivations', 'fields', 'events', 'tables', 'enums', 'functions', 'cronJobs', 'flows', 'connections', 'actors', 'workloads', 'collections', 'databases', 'externalTools', 'ruleSets'].map((kind) => [kind, {}])),
    plugins: [],
    services: { [id(1)]: { ...base(1), name: 'orders', description: 'orders' } },
    dataTypes: { STRING: text, [id(2)]: { ...base(2), name: 'Customer', description: '', isPredefined: false }, [id(3)]: { ...base(3), name: 'Order', description: '', isPredefined: false } },
    endpoints: { [id(4)]: { ...base(4), name: 'getToken', description: '', method: 'GET', path: '/token', serviceId: id(1) } },
    endpointResponseDataTypeAssociations: { [id(5)]: { ...base(5), endpointId: id(4), httpStatusCode: 200, dataTypeId: 'STRING', isArray: false }, [id(6)]: { ...base(6), endpointId: id(4), httpStatusCode: 404, dataTypeId: id(3), isArray: false } },
    relations: { [id(7)]: { ...base(7), serviceId: id(1), description: 'who ordered', from: { dataTypeId: id(2), fieldName: 'orders' }, to: { dataTypeId: id(3), fieldName: 'customer', optional: true }, cardinality: 'one-to-many', onDelete: 'SetNull' } },
  };
  const expected = renewIds(spec, counting()) as typeof spec;
  // Ids of their own: the ones that count are taken by the project above.
  let next = 500;
  const fresh = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
  const project = await importProjectSpecification(spec as never, { folder: join(dir, 'relations'), newId: fresh });
  const back = async () => JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(project.id)));
  const shift = (value: unknown) => JSON.parse(JSON.stringify(value).replace(/00000000-0000-4000-8000-(\d{12})/g, (_, n: string) => `00000000-0000-4000-8000-${String(Number(n) + 500).padStart(12, '0')}`));
  const first = await back();
  expect(first.relations).toBeUndefined();
  expect(first.endpointResponseDataTypeAssociations).toEqual(shift(expected.endpointResponseDataTypeAssociations));
  expect(first.dataTypes.STRING.isPredefined).toBe(true);

  const { handleApiRequest } = await import('../src/server/api/router');
  const call = (method: string, path: string, body: Record<string, unknown> = {}, query = '') => handleApiRequest({ method, segments: ['project', project.id, ...path.split('/')], query: new URLSearchParams(query), body });
  // A copy of the service has the answers too.
  const [service] = Object.keys(first.services);
  expect((await call('POST', `services/${service}/duplicate`)).status).toBe(201);
  const doubled = await back();
  expect(Object.values(doubled.endpointResponseDataTypeAssociations as Record<string, { dataTypeId: string }>).filter((row) => row.dataTypeId === 'STRING')).toHaveLength(2);
  const order = Object.values(first.dataTypes as Record<string, { id: string; name: string }>).find((type) => type.name === 'Order')!;
  const check = (await call('GET', `data-types/${order.id}/can-delete`)).body as { planHash: string };
  expect((await call('DELETE', `data-types/${order.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
  const after = await back();
  expect(Object.values(after.endpointResponseDataTypeAssociations as Record<string, { dataTypeId: string }>).map((row) => row.dataTypeId)).toEqual(['STRING', 'STRING']);
});

test('a plugin that is switched off is not installed, and one whose services are all missing applies to none', async () => {
  const [service] = Object.keys(original.services);
  const entry = (id: string, more: Record<string, unknown>) => ({ id: `genara/${id}`, version: '1.0.0', enabled: true, configuration: {}, serviceIds: [], ...more });
  // A specification 13 is migrated first, which drops both.
  const plugins = [entry('off', { enabled: false }), entry('lost', { serviceIds: ['gone'] }), entry('some', { serviceIds: [service, 'gone'] }), entry('all', {}), entry('job', { cronJobIds: ['gone'] })];
  const project = await importProjectSpecification({ ...original, plugins } as never, { folder: join(dir, 'switched-off') });
  const back = await buildProjectSpecificationFromDb(project.id);
  const every = Object.keys(original.services).length;
  expect(back.plugins?.map((plugin) => [plugin.id, plugin.appliesTo.length])).toEqual([['genara/lost', 0], ['genara/some', 1], ['genara/all', every], ['genara/job', every]]);
}, 60_000);
