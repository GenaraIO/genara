import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { useDataDir } from './use-data-dir';

const { prepareData } = await import('../src/server/data');

const FOLDER = resolve(import.meta.dir, '../../../databases/project-db/prisma/migrations');
const SPLIT = readdirSync(FOLDER).find((name) => name.endsWith('_genara_ad5fb794'))!;
const at = '2026-12-01T00:00:00.000Z';

let dir = '';
const open = (name: string): Client => createClient({ url: `file:${join(dir, `${name}.db`)}` });
const rows = async (name: string, sql: string): Promise<unknown[][]> => {
  const client = open(name);
  try {
    return (await client.execute(sql)).rows.map((row) => Object.values(row));
  } finally {
    client.close();
  }
};

/** genara-db.db as the version before the split left it. */
async function writeOldFile(): Promise<void> {
  const client = open('genara-db');
  await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const name of readdirSync(FOLDER, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name < SPLIT).map((entry) => entry.name).sort()) {
    await client.executeMultiple(readFileSync(join(FOLDER, name, 'migration.sql'), 'utf8'));
    await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
  }
  for (const [id, folder] of [['p1', '/tmp/shop'], ['p2', "/tmp/it's"]] as const) {
    await client.execute({ sql: 'INSERT INTO project (id, name, slug, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', args: [id, id, id, folder, at, at] });
    await client.execute({ sql: 'INSERT INTO service (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', args: [`s-${id}`, id, 'api', at, at] });
    for (const version of [1, 2]) {
      await client.execute({ sql: 'INSERT INTO entity_version (id, project_id, entity_type, entity_id, version, action, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', args: [`${id}-${version}`, id, 'SERVICE', `s-${id}`, version, 'UPDATED', '{"name":"api"}', at] });
    }
  }
  await client.execute({ sql: 'INSERT INTO local_plugin (id, path, kind, created_at) VALUES (?, ?, ?, ?)', args: ['l1', '/tmp/plugin', 'directory', at] });
  client.close();
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genara-split-'));
  useDataDir(dir);
});

describe('the split of genara-db', () => {
  test('every row arrives, the model stays whole and the old file is left alone', async () => {
    await writeOldFile();
    await prepareData();
    expect(await rows('project-db', 'SELECT id FROM project ORDER BY id')).toEqual([['p1'], ['p2']]);
    expect(await rows('local-db', 'SELECT project_id, slug FROM project_slug ORDER BY project_id')).toEqual([['p1', 'p1'], ['p2', 'p2']]);
    expect(await rows('project-db', 'SELECT id FROM service ORDER BY id')).toEqual([['s-p1'], ['s-p2']]);
    expect(await rows('history-db', 'SELECT id, state FROM entity_version ORDER BY id')).toEqual(['p1-1', 'p1-2', 'p2-1', 'p2-2'].map((id) => [id, '{"name":"api"}']));
    expect(await rows('local-db', 'SELECT project_id, path FROM project_folder ORDER BY project_id')).toEqual([['p1', '/tmp/shop'], ['p2', "/tmp/it's"]]);
    expect(await rows('local-db', 'SELECT id, path FROM local_plugin')).toEqual([['l1', '/tmp/plugin']]);
    expect(await rows('project-db', "SELECT name FROM sqlite_master WHERE name IN ('entity_version', 'local_plugin', 'project_git_target')")).toEqual([]);
    expect(await rows('project-db', "SELECT name FROM pragma_table_info('project') WHERE name = 'folder_path'")).toEqual([]);
    expect(await rows('genara-db', 'SELECT count(*) FROM entity_version')).toEqual([[4]]);
    expect(await rows('genara-db', 'SELECT folder_path FROM project ORDER BY id')).toEqual([['/tmp/shop'], ["/tmp/it's"]]);
  }, 30_000);

  test('a second start copies nothing again: what was deleted since stays deleted', async () => {
    await writeOldFile();
    await prepareData();
    for (const [name, sql] of [['project-db', "DELETE FROM project WHERE id = 'p2'"], ['history-db', "DELETE FROM entity_version WHERE project_id = 'p2'"], ['local-db', 'DELETE FROM local_plugin']] as const) await rows(name, sql);
    await prepareData();
    expect(await rows('project-db', 'SELECT id FROM project')).toEqual([['p1']]);
    expect(await rows('history-db', 'SELECT id FROM entity_version ORDER BY id')).toEqual([['p1-1'], ['p1-2']]);
    expect(await rows('local-db', 'SELECT id FROM local_plugin')).toEqual([]);
  });

  test('a start that broke off after copying rows is finished by the next one', async () => {
    await writeOldFile();
    await prepareData();
    // project-db as it was before its last migration, the two others filled already.
    const { copyFileSync, rmSync } = await import('node:fs');
    for (const suffix of ['', '-wal', '-shm']) rmSync(join(dir, `project-db.db${suffix}`), { force: true });
    copyFileSync(join(dir, 'genara-db.db'), join(dir, 'project-db.db'));
    await prepareData();
    expect(await rows('history-db', 'SELECT count(*) FROM entity_version')).toEqual([[4]]);
    expect(await rows('local-db', 'SELECT count(*) FROM project_folder')).toEqual([[2]]);
    expect(await rows('project-db', 'SELECT count(*) FROM project')).toEqual([[2]]);
  });

  test('without an old file three empty databases start', async () => {
    await prepareData();
    expect(await rows('project-db', 'SELECT count(*) FROM project')).toEqual([[0]]);
    expect(await rows('history-db', 'SELECT count(*) FROM entity_version')).toEqual([[0]]);
    expect(await rows('local-db', 'SELECT count(*) FROM project_folder')).toEqual([[0]]);
    expect(existsSync(join(dir, 'genara-db.db'))).toBe(false);
  });
});
