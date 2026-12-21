import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-import-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;

const { prepareData } = await import('../src/server/data');
const { importProjectSpecification, SpecImportError } = await import('../src/spec/import');
const { buildProjectSpecificationFromDb } = await import('../src/spec/export');

// The repository's own model, as the last `genara run` left it: the largest specification at hand.
const original = JSON.parse(readFileSync(resolve(import.meta.dir, '../../../.genara/spec.json'), 'utf8'));
// The platform takes umlauts in names, the local name rule does not: the export would refuse them, so they are spelled out.
const spellOut = (text: string): string => text.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
for (const kind of ['workflows', 'processes']) for (const row of Object.values(original[kind] as Record<string, { name: string }>)) row.name = spellOut(row.name);
const pick = (record: Record<string, Record<string, unknown>>, keys: string[], keep: (row: Record<string, unknown>) => boolean = () => true) =>
  Object.fromEntries(Object.entries(record ?? {}).filter(([, row]) => keep(row)).map(([id, row]) => [id, Object.fromEntries(keys.map((key) => [key, row[key] ?? null]))]));

test('a specification comes back from the tables as it went in', async () => {
  await prepareData(['genara-db']);
  const folder = join(dir, 'project');
  const project = await importProjectSpecification(original, { folder });
  expect(project.id).toBe(original.id);
  expect(JSON.parse(readFileSync(join(folder, '.genara', 'project.json'), 'utf8'))).toEqual({ projectId: original.id, backend: 'local' });

  // As JSON, the way the export writes it: dates become strings.
  const back = JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(project.id)));
  expect(pick(back.services as never, ['name', 'baseUrl'])).toEqual(pick(original.services, ['name', 'baseUrl']));
  expect(pick(back.endpoints as never, ['name', 'method', 'path', 'serviceId', 'bodyDatatypeId', 'queryParamDatatypeId'])).toEqual(pick(original.endpoints, ['name', 'method', 'path', 'serviceId', 'bodyDatatypeId', 'queryParamDatatypeId']));
  const own = (row: Record<string, unknown>) => row.isPredefined !== true;
  expect(pick(back.dataTypes as never, ['name', 'description'], own)).toEqual(pick(original.dataTypes, ['name', 'description'], own));
  const fieldKeys = ['name', 'parentDataTypeId', 'dataTypeId', 'isRequired', 'isArray', 'enumId', 'inheritedFrom'];
  expect(pick(back.fields as never, fieldKeys)).toEqual(pick(original.fields, fieldKeys));
  for (const kind of ['tables', 'enums', 'workflows', 'processes', 'cronJobs', 'externalTools', 'databases', 'ruleSets', 'endpointResponseDataTypeAssociations']) {
    expect(Object.keys((back as never)[kind] ?? {}).sort()).toEqual(Object.keys(original[kind] ?? {}).sort());
  }
  expect(back.workflows).toEqual(original.workflows);
  expect(back.plugins).toEqual(original.plugins);
  // Roles and AUTHENTICATED are stored; every other entry the export derives again from the workflows.
  expect(back.accessControlAllowList).toEqual(original.accessControlAllowList);
}, 60_000);

test('refuses a second import of the same project', async () => {
  await expect(importProjectSpecification(original, { folder: join(dir, 'again') })).rejects.toBeInstanceOf(SpecImportError);
  expect(existsSync(join(dir, 'again'))).toBe(false);
});
