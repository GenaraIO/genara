import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// A data folder and GENARA_HOME of their own, set before the database is opened.
const dir = mkdtempSync(path.join(tmpdir(), 'genara-folder-project-'));
const KEYS = ['GENARA_DATA_DIR', 'GENARA_DB_DATABASE_URL', 'GENARA_PROJECTS_DIR', 'GENARA_HOME'] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${path.join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = path.join(dir, 'projects');
process.env.GENARA_HOME = path.join(dir, 'home');

const { prepareFolderProject } = await import('../src/local-project');
const { openLocalDb } = await import('../src/local-db');
const { linkFolderToLocalProject, readProjectState } = await import('../../../packages/core/src/config');

// The test files share one process: the next one gets the environment back as it was.
afterAll(() => {
  for (const key of KEYS) before[key] === undefined ? delete process.env[key] : (process.env[key] = before[key]);
  rmSync(dir, { recursive: true, force: true });
});

// Ids are unique across the database: the service takes its id from the project's.
const spec = (id: string, name: string, service: string) => ({ id, name, slug: name.toLowerCase(), services: { s1: { id: `${id.slice(0, 8)}-1111-4111-8111-111111111111`, name: service } } });

function folder(name: string, pointer: object, specification?: object): string {
  const root = path.join(dir, name);
  mkdirSync(path.join(root, '.genara', 'sub'), { recursive: true });
  writeFileSync(path.join(root, '.genara', 'project.json'), JSON.stringify(pointer));
  if (specification) writeFileSync(path.join(root, '.genara', 'spec.json'), JSON.stringify(specification));
  return root;
}

describe('genara studio in a project folder', () => {
  it('shows nothing outside a project folder', async () => {
    expect(await prepareFolderProject(mkdtempSync(path.join(dir, 'empty-')))).toBeNull();
  });

  it('creates a cloned local project from its specification, every id kept', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const root = folder('cloned', { projectId: id, backend: 'local' }, spec(id, 'Cloned', 'orders'));
    const shown = await prepareFolderProject(path.join(root, '.genara', 'sub'));
    expect(shown).toMatchObject({ slug: 'cloned', name: 'Cloned' });
    const db = await openLocalDb();
    expect((await db.service.findMany({ where: { project_id: id } })).map((row) => row.name)).toEqual(['orders']);
    // The next start finds it in the database and leaves it as it is.
    expect((await prepareFolderProject(root))?.note).toBeUndefined();
  });

  it('shows a platform project as its pulled copy and refreshes it when the specification changed', async () => {
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const root = folder('platform', { projectId: id, backend: 'cloud' }, spec(id, 'Platform', 'billing'));
    expect((await prepareFolderProject(root))?.note).toContain('genara run');
    const db = await openLocalDb();
    writeFileSync(path.join(root, '.genara', 'spec.json'), JSON.stringify(spec(id, 'Platform', 'invoices')));
    const again = await prepareFolderProject(root);
    expect(again?.slug).toBe('platform');
    expect((await db.service.findMany({ where: { project_id: id } })).map((row) => row.name)).toEqual(['invoices']);
  });

  it('keeps a copy changed in the web app unless the user says to replace it', async () => {
    const id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const root = folder('edited', { projectId: id, backend: 'cloud' }, spec(id, 'Edited', 'billing'));
    await prepareFolderProject(root);
    const db = await openLocalDb();
    // A change in the web app, after the copy was taken.
    await db.entityVersion.create({ data: { id: crypto.randomUUID(), project_id: id, entity_type: 'service', entity_id: 'x', version: 1, action: 'UPDATE', created_at: new Date(Date.now() + 1000) } });
    writeFileSync(path.join(root, '.genara', 'spec.json'), JSON.stringify(spec(id, 'Edited', 'invoices')));
    const names = async () => (await db.service.findMany({ where: { project_id: id } })).map((row) => row.name);

    const questions: string[] = [];
    const kept = await prepareFolderProject(root, { ask: async (question) => (questions.push(question), false) });
    expect(questions[0]).toContain('1 change made in the web app');
    expect(kept?.note).toContain('genara studio --refresh');
    expect(await names()).toEqual(['billing']);
    // Without a terminal nobody is asked, and the copy stays as well.
    expect((await prepareFolderProject(root))?.note).toContain('--refresh');

    await prepareFolderProject(root, { replace: true });
    expect(await names()).toEqual(['invoices']);
  });
});

describe('the folder a local project renders into', () => {
  it('gets the pointer file, and an old pointer of the same project its backend; another project stays', () => {
    const fresh = path.join(dir, 'export-fresh');
    linkFolderToLocalProject(fresh, 'p1');
    expect(readProjectState(fresh)).toEqual({ projectId: 'p1', backend: 'local' });
    const old = folder('export-old', { projectId: 'p2' });
    linkFolderToLocalProject(old, 'p2');
    expect(readProjectState(old)).toEqual({ projectId: 'p2', backend: 'local' });
    const cloud = folder('export-cloud', { projectId: 'p3', backend: 'cloud' });
    linkFolderToLocalProject(cloud, 'p3');
    expect(JSON.parse(readFileSync(path.join(cloud, '.genara', 'project.json'), 'utf8'))).toEqual({ projectId: 'p3', backend: 'cloud' });
  });
});
