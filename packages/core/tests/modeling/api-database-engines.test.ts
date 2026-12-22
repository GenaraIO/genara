import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-database-engines-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');

const { prepareData } = await import('../../src/server/data');
const { getDb } = await import('../../src/db');
const { pickEngine } = await import('../../src/modeling/database-engines');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Database = { id: string; name: string; kind: string; engine?: string };

let projectId = '';
let slug = '';
const path = () => `project/${slug}/databases`;
const install = (pluginId: string, version: string, enabled: boolean, databaseIds: string[] = []) => {
  const now = new Date();
  return getDb().pluginInstallation.create({
    data: { id: `${pluginId}-${projectId}`, project_id: projectId, plugin_id: pluginId, version, enabled, config: {}, service_ids: [], cron_job_ids: [], database_ids: databaseIds, tool_ids: [], created_at: now, updated_at: now },
  });
};

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Engines');
  projectId = project.id;
  slug = project.slug;
});

describe('the engine a database list shows', () => {
  it('is the legacy one of the kind while no enabled plugin serves the database', async () => {
    const main = bodyOf<Database>(await call('POST', path(), { name: 'main', kind: 'relational' }));
    expect(main.engine).toBe('postgresql');
    await install('genara/sqlite', '0.5.0', false);
    expect(bodyOf<Database>(await call('GET', `${path()}/${main.id}`)).engine).toBe('postgresql');
  });

  it('is sqlite once genara/sqlite, a local plugin, is enabled (benchmark: engine postgresql, provider sqlite)', async () => {
    await getDb().localPlugin.create({ data: { id: 'local-sqlite', path: join(import.meta.dir, '../../../../plugins/sqlite'), kind: 'directory', plugin_id: 'genara/sqlite', created_at: new Date() } });
    await getDb().pluginInstallation.update({ where: { id: `genara/sqlite-${projectId}` }, data: { enabled: true } });
    const list = bodyOf<Database[]>(await call('GET', path()));
    expect(list.find((row) => row.name === 'main')).toMatchObject({ kind: 'relational', engine: 'sqlite' });
    expect(bodyOf<Database>(await call('POST', path(), { name: 'fresh', kind: 'relational' })).engine).toBe('sqlite');
  });

  it('reads a plugin that is not local from the cache of its pinned version, and a plugin that names the database wins', async () => {
    const cached = join(dir, 'home', 'plugins', 'acme', 'pg', '1.2.0');
    mkdirSync(cached, { recursive: true });
    const manifest = { id: 'acme/pg', version: '1.2.0', contributes: { persistence: [{ id: 'acme-pg', scope: 'relational', binding: 'database' }] } };
    writeFileSync(join(cached, 'artifact.json'), JSON.stringify({ packageVersion: 1, manifest, bundle: { formatVersion: 1, entry: 'x', files: {} } }));
    const named = bodyOf<Database>(await call('POST', path(), { name: 'named', kind: 'relational' }));
    await install('acme/pg', '1.2.0', true, [named.id]);
    const list = bodyOf<Database[]>(await call('GET', path()));
    expect(list.find((row) => row.name === 'named')!.engine).toBe('acme-pg');
    expect(list.find((row) => row.name === 'main')!.engine).toBe('sqlite');
    expect(bodyOf<Database>(await call('POST', path(), { name: 'cache', kind: 'keyvalue' })).engine).toBeUndefined();
  });
});

describe('pickEngine', () => {
  const offer = (id: string, scope: string, binding: string) => ({ id, scope, binding });
  it('takes a project-bound offer for every database of its kind, a database-bound one only for its chosen databases', () => {
    const installed = [
      { offers: [offer('mongo', 'collection', 'project')], databaseIds: [] },
      { offers: [offer('pg', 'relational', 'database')], databaseIds: ['d2'] },
    ];
    expect(pickEngine(installed, { id: 'd1', kind: 'relational' })).toBeUndefined();
    expect(pickEngine(installed, { id: 'd2', kind: 'relational' })).toBe('pg');
    expect(pickEngine(installed, { id: 'd9', kind: 'collection' })).toBe('mongo');
    expect(pickEngine([{ offers: [offer('pg', 'relational', 'database')], databaseIds: [] }], { id: 'd1', kind: 'relational' })).toBe('pg');
    expect(pickEngine([], { id: 'd1', kind: 'vector' })).toBeUndefined();
  });
});
