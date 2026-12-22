import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-field-types-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');

type DataType = { id: string; fields: { name: string; dataTypeId: string }[] };

let slug = '';
const base = () => `project/${slug}/data-types`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  slug = (await createTestProject('Field types')).slug;
});

describe('the type of a field', () => {
  it('names a data type of the project by its name or, as the platform does, by its id', async () => {
    const pet = bodyOf<DataType>(await call('POST', base(), { name: 'Pet', fields: [{ name: 'name', type: 'STRING', isRequired: true, isArray: false }] }));
    const made = await call('POST', base(), {
      name: 'Basket',
      fields: [
        { name: 'byName', type: 'Pet', isRequired: false, isArray: false },
        { name: 'byId', type: pet.id, isRequired: false, isArray: true },
      ],
    });
    expect(made.status).toBe(201);
    expect(bodyOf<DataType>(made).fields.map((field) => field.dataTypeId)).toEqual([pet.id, pet.id]);
    expect((await call('POST', base(), { name: 'Bad', fields: [{ name: 'x', type: 'Nothing', isRequired: true, isArray: false }] })).body).toMatchObject({ code: 'ERR_FIELD_TYPE_UNKNOWN' });
  });
});
