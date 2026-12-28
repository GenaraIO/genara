import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-database-engines-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');

const { prepareData } = await import('../../src/server/data');
const { getDb, getLocalDb } = await import('../../src/db');
const { pickEngine } = await import('../../src/modeling/database-engines');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Database = { id: string; name: string; kind: string; engine?: string };

let projectId = '';
let slug = '';
const path = () => `project/${slug}/databases`;
const install = (pluginId: string, version: string, databaseIds: string[] = []) => {
  const now = new Date();
  return getDb().pluginInstallation.create({
    data: { id: `${pluginId}-${projectId}`, project_id: projectId, plugin_id: pluginId, version, config: {}, plugin_installation_element: { create: databaseIds.map((element_id) => ({ element_type: 'database', element_id })) }, created_at: now, updated_at: now },
  });
};

beforeAll(async () => {
  await prepareData();
  const project = await createTestProject('Engines');
  projectId = project.id;
  slug = project.slug;
});

describe('the engine a database list shows', () => {
  it('is the legacy one of the kind while no installed plugin serves the database', async () => {
    const main = bodyOf<Database>(await call('POST', path(), { name: 'main', kind: 'relational' }));
    expect(main.engine).toBe('postgresql');
    expect(bodyOf<Database>(await call('GET', `${path()}/${main.id}`)).engine).toBe('postgresql');
  });

  it('is sqlite once genara/sqlite, a local plugin, applies to it, and for a new database next to it (benchmark: engine postgresql, provider sqlite)', async () => {
    await getLocalDb().localPlugin.create({ data: { id: 'local-sqlite', path: join(import.meta.dir, '../../../../plugins/sqlite'), kind: 'directory', plugin_id: 'genara/sqlite', created_at: new Date() } });
    const [main] = bodyOf<Database[]>(await call('GET', path()));
    await install('genara/sqlite', '0.5.0', [main!.id]);
    const list = bodyOf<Database[]>(await call('GET', path()));
    expect(list.find((row) => row.name === 'main')).toMatchObject({ kind: 'relational', engine: 'sqlite' });
    expect(bodyOf<Database>(await call('POST', path(), { name: 'fresh', kind: 'relational' })).engine).toBe('sqlite');
  });

  it('reads a plugin that is not local from the cache of its pinned version', async () => {
    const cached = join(dir, 'home', 'plugins', 'acme', 'pg', '1.2.0');
    mkdirSync(cached, { recursive: true });
    const manifest = { id: 'acme/pg', version: '1.2.0', contributes: { persistence: [{ id: 'acme-pg', scope: 'relational' }] } };
    writeFileSync(join(cached, 'artifact.json'), JSON.stringify({ packageVersion: 1, manifest, bundle: { formatVersion: 1, entry: 'x', files: {} } }));
    const named = bodyOf<Database>(await call('POST', path(), { name: 'named', kind: 'relational' }));
    await getDb().pluginInstallationElement.deleteMany({ where: { element_id: named.id } });
    await install('acme/pg', '1.2.0', [named.id]);
    const list = bodyOf<Database[]>(await call('GET', path()));
    expect(list.find((row) => row.name === 'named')!.engine).toBe('acme-pg');
    expect(list.find((row) => row.name === 'main')!.engine).toBe('sqlite');
    expect(bodyOf<Database>(await call('POST', path(), { name: 'cache', kind: 'keyvalue' })).engine).toBeUndefined();
  });
});

describe('pickEngine', () => {
  const plugin = (id: string, scope: string, databaseId: string, types = ['database']) => ({ manifest: { appliesTo: types, contributes: { persistence: [{ id, scope }] } }, appliesTo: [{ type: 'database' as const, id: databaseId }] });
  it('takes the offer of a plugin that applies to the database, and no other', () => {
    const installed = [plugin('mongo', 'collection', 'd9'), plugin('pg', 'relational', 'd2')];
    expect(pickEngine(installed, { id: 'd1', kind: 'relational' })).toBeUndefined();
    expect(pickEngine(installed, { id: 'd2', kind: 'relational' })).toBe('pg');
    expect(pickEngine(installed, { id: 'd9', kind: 'collection' })).toBe('mongo');
    expect(pickEngine([], { id: 'd1', kind: 'vector' })).toBeUndefined();
  });

  it('believes genara/sqlite, not the Prisma beside it that was written for PostgreSQL', () => {
    const installed = [plugin('postgresql', 'relational', 'd1', ['service', 'database']), plugin('sqlite', 'relational', 'd1')];
    expect(pickEngine(installed, { id: 'd1', kind: 'relational' })).toBe('sqlite');
  });
});
