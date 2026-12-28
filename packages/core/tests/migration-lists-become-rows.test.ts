import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-migration-lists-'));
useDataDir(dir);

const { prepareData } = await import('../src/server/data');

const MIGRATIONS = resolve(import.meta.dir, '../../../databases/project-db/prisma/migrations');
// Takes the JSON lists, the short name and the relations out of project-db.
const NORMALIZED = readdirSync(MIGRATIONS).find((name) => name.endsWith('_genara_0166b277'))!;
const at = '2026-12-01T00:00:00.000Z';

const insert = (table: string, row: Record<string, string | number | null>) => ({
  sql: `INSERT INTO "${table}" (${Object.keys(row).map((name) => `"${name}"`).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
  args: Object.values(row),
});
const stamps = { created_at: at, updated_at: at };

test('what the lists of a project held is there as rows after the update, and nothing covers more than before', async () => {
  const client = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
  await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const name of readdirSync(MIGRATIONS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name < NORMALIZED).map((entry) => entry.name).sort()) {
    await client.executeMultiple(readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'));
    await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
  }
  const installation = (id: string, lists: Record<string, string>) =>
    insert('plugin_installation', { id, project_id: 'p1', plugin_id: `genara/${id}`, enabled: 1, config: '{}', service_ids: '[]', cron_job_ids: '[]', database_ids: '[]', tool_ids: '[]', ...lists, ...stamps });
  for (const statement of [
    insert('project', { id: 'p1', name: 'Shop', slug: 'shop', architecture: 'monolith', tags: '["web","beta","web"]', ...stamps }),
    insert('project', { id: 'p2', name: 'Old', slug: 'old~p2', architecture: 'mesh', tags: '[]', deleted_at: at, ...stamps }),
    insert('service', { id: 'orders', project_id: 'p1', name: 'orders', ...stamps }),
    insert('service', { id: 'billing', project_id: 'p1', name: 'billing', ...stamps }),
    insert('service', { id: 'foreign', project_id: 'p2', name: 'foreign', ...stamps }),
    insert('database', { id: 'main', project_id: 'p1', name: 'main', ...stamps }),
    insert('cron_job', { id: 'nightly', project_id: 'p1', name: 'nightly', schedule: '0 0 * * *', ...stamps }),
    insert('external_tool', { id: 'stripe', project_id: 'p1', name: 'stripe', ...stamps }),
    installation('all', {}),
    installation('chosen', { service_ids: '["orders","gone","orders"]', cron_job_ids: '["nightly"]', database_ids: '["main"]', tool_ids: '["stripe"]' }),
    installation('lost', { service_ids: '["gone"]' }),
    installation('elsewhere', { service_ids: '["foreign"]' }),
    installation('lost-database', { database_ids: '["gone"]' }),
    installation('lost-job', { cron_job_ids: '["gone"]' }),
    insert('rule_set', { id: 'mail', project_id: 'p1', name: 'mail', field_type: 'STRING', suggest_for: '["email","mail"]', ...stamps }),
    insert('workload', { id: 'core', project_id: 'p1', name: 'core', service_ids: '["orders","billing"]', ...stamps }),
    insert('workload', { id: 'empty', project_id: 'p1', name: 'empty', service_ids: '["gone"]', ...stamps }),
    insert('actor', { id: 'world', project_id: 'p1', name: 'World', identity_kind: 'public', ...stamps }),
    insert('endpoint', { id: 'list', project_id: 'p1', service_id: 'orders', name: 'list', method: 'GET', path: '/', query_param_datatype_id: 'gone', ...stamps }),
  ]) await client.execute(statement);
  client.close();

  await prepareData();

  const read = async (url: string, sql: string) => {
    const after = createClient({ url });
    try {
      return (await after.execute(sql)).rows.map((row) => Object.values(row));
    } finally {
      after.close();
    }
  };
  const rows = (sql: string) => read(process.env.PROJECT_DB_DATABASE_URL!, sql);
  expect(await rows('SELECT project_id, tag FROM project_tag ORDER BY tag')).toEqual([['p1', 'beta'], ['p1', 'web']]);
  expect(await rows('SELECT id, architecture FROM project ORDER BY id')).toEqual([['p1', 'monolith'], ['p2', 'microservice']]);
  // Spec 14 wrote out what an empty list meant: every service to `all` and `lost-job`, no database, job or tool.
  expect(await rows('SELECT plugin_installation_id, element_type, element_id FROM plugin_installation_element ORDER BY 1, 2, 3')).toEqual([
    ['all', 'service', 'billing'], ['all', 'service', 'orders'],
    ['chosen', 'cronJob', 'nightly'], ['chosen', 'database', 'main'], ['chosen', 'externalTool', 'stripe'], ['chosen', 'service', 'orders'],
    ['lost-job', 'service', 'billing'], ['lost-job', 'service', 'orders'],
  ]);
  // No row meant "every service" then: what had chosen only services that are gone must not cover all of them now, so it is gone too.
  expect(await rows('SELECT id FROM plugin_installation ORDER BY id')).toEqual([['all'], ['chosen'], ['lost-job']]);
  expect(await rows('SELECT rule_set_id, field_name FROM rule_set_suggestion ORDER BY field_name')).toEqual([['mail', 'email'], ['mail', 'mail']]);
  expect(await rows('SELECT workload_id, service_id FROM workload_service ORDER BY service_id')).toEqual([['core', 'billing'], ['core', 'orders']]);
  expect(await rows('SELECT id FROM workload')).toEqual([['core']]);
  expect(await rows('SELECT name, identity FROM actor')).toEqual([['World', 'public']]);
  expect(await rows('SELECT id, query_param_datatype_id FROM endpoint')).toEqual([['list', null]]);
  expect(await rows('PRAGMA foreign_key_check')).toEqual([]);
  expect(await read(process.env.LOCAL_DB_DATABASE_URL!, 'SELECT project_id, slug FROM project_slug ORDER BY project_id')).toEqual([['p1', 'shop'], ['p2', 'old~p2']]);
});
