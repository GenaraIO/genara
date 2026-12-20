import { beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-folder-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, bodyOf } = await import('./api-call');

type Project = { id: string; slug: string; folder: string };

beforeAll(async () => {
  await prepareData(['genara-db']);
});

describe('the folder of a project made in the web app', () => {
  it('names the default root, and puts a project there under its slug unless asked otherwise', async () => {
    expect(bodyOf<{ folderRoot: string }>(await call('GET', 'project/defaults'))).toEqual({ folderRoot: join(dir, 'projects') });
    const made = bodyOf<Project>(await call('POST', 'project', { name: 'Shop', architecture: 'microservice' }));
    expect(made.folder).toBe(join(dir, 'projects', 'shop'));
    expect(existsSync(join(made.folder, '.genara', 'project.json'))).toBe(true);
  });

  it('takes a folder the person names', async () => {
    const own = join(dir, 'elsewhere', 'billing');
    expect(bodyOf<Project>(await call('POST', 'project', { name: 'Billing', folder: own })).folder).toBe(own);
  });

  it('refuses a relative folder and one another project lives in', async () => {
    expect((await call('POST', 'project', { name: 'Rel', folder: 'shop' })).body).toMatchObject({ details: [{ field: 'folder', code: 'ERR_PROJECT_FOLDER_NOT_ABSOLUTE' }] });
    const taken = join(dir, 'taken');
    mkdirSync(join(taken, '.genara'), { recursive: true });
    writeFileSync(join(taken, '.genara', 'project.json'), '{"projectId":"other"}');
    const refused = await call('POST', 'project', { name: 'Taken', folder: taken });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ details: [{ field: 'folder', code: 'ERR_PROJECT_FOLDER_IN_USE' }] });
  });
});
