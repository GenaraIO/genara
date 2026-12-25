import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-migration-rows-'));
useDataDir(dir);

const { prepareData } = await import('../src/server/data');

const FOLDER = resolve(import.meta.dir, '../../../databases/project-db/prisma/migrations');
// Adds tags, relations and answers with a predefined type; it builds the project table anew, on which every other table hangs.
const REBUILD = readdirSync(FOLDER).find((name) => name.endsWith('_genara_f52bfa4f'))!;
const at = '2026-12-01T00:00:00.000Z';

test('building the project table anew takes no row of the project along', async () => {
  // The one file every installation had before the split; the start makes project-db of it.
  const client = createClient({ url: `file:${join(dir, 'genara-db.db')}` });
  await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const name of readdirSync(FOLDER, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name < REBUILD).map((entry) => entry.name).sort()) {
    await client.executeMultiple(readFileSync(join(FOLDER, name, 'migration.sql'), 'utf8'));
    await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
  }
  await client.execute({ sql: 'INSERT INTO project (id, name, slug, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', args: ['p', 'Shop', 'shop', '/tmp/shop', at, at] });
  await client.execute({ sql: 'INSERT INTO service (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', args: ['s', 'p', 'api', at, at] });
  await client.execute({ sql: 'INSERT INTO data_type (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', args: ['t', 'p', 'Order', at, at] });
  await client.execute({ sql: 'INSERT INTO endpoint (id, project_id, service_id, name, method, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', args: ['e', 'p', 's', 'get', 'GET', '/', at, at] });
  await client.execute({ sql: 'INSERT INTO endpoint_response_association (id, project_id, http_status_code, endpoint_id, data_type_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', args: ['r', 'p', 200, 'e', 't', at, at] });
  client.close();

  await prepareData();

  const after = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
  const rows = async (sql: string) => (await after.execute(sql)).rows.map((row) => Object.values(row));
  expect(await rows('SELECT id, name, tags FROM project')).toEqual([['p', 'Shop', '[]']]);
  expect(await rows('SELECT id FROM service')).toEqual([['s']]);
  expect(await rows('SELECT id FROM endpoint')).toEqual([['e']]);
  expect(await rows('SELECT id, data_type_id, is_predefined_data_type FROM endpoint_response_association')).toEqual([['r', 't', 0]]);
  after.close();
});
