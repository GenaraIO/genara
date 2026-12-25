import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { useDataDir } from '../../../packages/core/tests/use-data-dir';

// A data folder and GENARA_HOME of their own, set before the database is opened.
const dir = mkdtempSync(path.join(tmpdir(), 'genara-folder-project-'));
const KEYS = ['GENARA_DATA_DIR', 'PROJECT_DB_DATABASE_URL', 'HISTORY_DB_DATABASE_URL', 'LOCAL_DB_DATABASE_URL', 'GENARA_PROJECTS_DIR', 'GENARA_HOME'] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = path.join(dir, 'projects');
process.env.GENARA_HOME = path.join(dir, 'home');

const { prepareFolderProject } = await import('../src/local-project');
const { findPlatformPage } = await import('../src/extension');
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

  it('creates a cloned local project from its specification as a copy with ids of its own, and points the folder at it', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const root = folder('cloned', { projectId: id, backend: 'local' }, spec(id, 'Cloned', 'orders'));
    const shown = await prepareFolderProject(path.join(root, '.genara', 'sub'));
    expect(shown).toMatchObject({ slug: 'cloned', name: 'Cloned' });
    const copy = readProjectState(root)!;
    expect(copy.backend).toBe('local');
    expect(copy.projectId).not.toBe(id);
    const db = await openLocalDb();
    expect((await db.service.findMany({ where: { project_id: copy.projectId } })).map((row) => row.name)).toEqual(['orders']);
    expect(await db.project.findUnique({ where: { id } })).toBeNull();
    // The next start finds it in the database and leaves it as it is.
    expect((await prepareFolderProject(root))?.note).toBeUndefined();
  });

  it('copies nothing of a platform project: the platform shows it', async () => {
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const root = folder('platform', { projectId: id, backend: 'cloud' }, spec(id, 'Platform', 'billing'));
    expect(await prepareFolderProject(root)).toBeNull();
    const db = await openLocalDb();
    expect(await db.project.count({ where: { name: 'Platform' } })).toBe(0);
  });
});

describe('the page of a platform project', () => {
  const credentials = { apiBase: 'https://app.genara.io/', sessionId: 's' };

  it('is the project on the platform, by owner and slug', async () => {
    const root = folder('page', { projectId: 'p-cloud', backend: 'cloud' });
    const page = await findPlatformPage(root, credentials, async () => ({ id: 'p-cloud', name: 'Shop', slug: 'shop', owner: { id: 'n1', name: 'raphael_schuetz' } }));
    expect(page?.url).toBe('https://app.genara.io/project/raphael_schuetz/shop');
  });

  it('is the list of projects without a login or an answer, and none for a local project', async () => {
    const root = folder('page-offline', { projectId: 'p-cloud', backend: 'cloud' });
    expect((await findPlatformPage(root, null))?.url).toBe('https://app.genara.io/projects');
    expect((await findPlatformPage(root, credentials, async () => Promise.reject(new Error('offline'))))?.url).toBe('https://app.genara.io/projects');
    expect(await findPlatformPage(folder('page-local', { projectId: 'p1', backend: 'local' }), credentials)).toBeNull();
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
