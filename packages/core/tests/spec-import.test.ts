import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-import-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;

const { prepareData } = await import('../src/server/data');
const { importProjectSpecification, renewIds } = await import('../src/spec/import');
const { buildProjectSpecificationFromDb } = await import('../src/spec/export');
const { migrateSpec12To13 } = await import('@genara-io/model');

// The repository's own model, as the last `genara run` left it: the largest specification at hand.
const original = JSON.parse(readFileSync(resolve(import.meta.dir, '../../../.genara/spec.json'), 'utf8'));
// The platform takes umlauts in names, the local name rule does not: the export would refuse them, so they are spelled out.
const spellOut = (text: string): string => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
for (const kind of ['workflows', 'processes', 'flows', 'functions']) for (const row of Object.values((original[kind] ?? {}) as Record<string, { name: string }>)) row.name = spellOut(row.name);
// What the import stores: a specification from before 13.0.0 migrated, then every id renewed.
const migrated = migrateSpec12To13(original).spec as typeof original;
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
  await prepareData(['genara-db']);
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
  expect(back.plugins).toEqual(expected.plugins);
}, 60_000);

test('a second import is a second copy, in a folder of its own', async () => {
  const again = await importProjectSpecification(original, { folder: join(dir, 'again') });
  expect(again.id).not.toBe(original.id);
  expect(existsSync(join(dir, 'again', '.genara', 'project.json'))).toBe(true);
  await expect(importProjectSpecification(original, { folder: join(dir, 'again') })).rejects.toThrow('belongs to project');
});
