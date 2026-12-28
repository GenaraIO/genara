import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-spec-14-upgrade-'));
useDataDir(dir);

const { prepareData } = await import('../src/server/data');

const MIGRATIONS = resolve(import.meta.dir, '../../../databases/project-db/prisma/migrations');
// One table for what a plugin applies to, in place of the four lists.
const SPEC_14 = readdirSync(MIGRATIONS).find((name) => name.endsWith('_genara_23272342'))!;
const at = '2026-12-27T00:00:00.000Z';

const insert = (table: string, row: Record<string, string | number | null>) => ({
  sql: `INSERT INTO "${table}" (${Object.keys(row).map((name) => `"${name}"`).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
  args: Object.values(row),
});
const stamps = { created_at: at, updated_at: at };
const own = { project_id: 'p1', ...stamps };

test('a list of a plugin becomes its elements, and an empty one what it meant to that plugin', async () => {
  const client = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
  await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const name of readdirSync(MIGRATIONS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name < SPEC_14).map((entry) => entry.name).sort()) {
    await client.executeMultiple(readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'));
    await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
  }
  const install = (name: string, more: Record<string, string> = {}) => insert('plugin_installation', { id: name, plugin_id: `genara/${name}`, config: '{"options":{"kept":true}}', ...own, ...more });
  for (const statement of [
    insert('project', { id: 'p1', name: 'Shop', ...stamps }),
    insert('service', { id: 'orders', name: 'orders', ...own }),
    insert('service', { id: 'billing', name: 'billing', ...own }),
    insert('database', { id: 'shop', name: 'shop', ...own }),
    insert('database', { id: 'feeds', name: 'feeds', kind: 'collection', engine: 'mongodb', ...own }),
    insert('external_tool', { id: 'cache', name: 'cache', ...own }),
    insert('data_type', { id: 'order', name: 'Order', ...own }),
    insert('field', { id: 'total', name: 'total', parent_data_type_id: 'order', data_type_id: 'NUMBER', is_predefined_data_type: 1, is_required: 1, is_array: 0, ...own }),
    insert('event', { id: 'placed', name: 'placed', payload_data_type_id: 'order', ...own }),
    insert('event', { id: 'refunded', name: 'refunded', payload_data_type_id: 'order', ...own }),
    insert('endpoint', { id: 'place', name: 'place', method: 'POST', path: '/orders', service_id: 'orders', ...own }),
    insert('connection', { id: 'c1', from_type: 'endpoint', from_id: 'place', to_type: 'event', to_id: 'placed', ...own }),
    install('nestjs', { service_config: '{"orders":{"options":{"health":false}}}', refinements: '[{"fieldId":"total","type":"MONEY"},{"fieldId":"gone","type":"MONEY"}]' }),
    install('zod'),
    install('kafka'),
    install('nats'),
    install('postgresql'),
    install('valkey'),
    insert('plugin_installation_service', { plugin_installation_id: 'zod', service_id: 'billing' }),
    insert('plugin_installation_tool', { plugin_installation_id: 'valkey', external_tool_id: 'cache' }),
  ]) await client.execute(statement);
  client.close();

  await prepareData();

  const after = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
  const elements = async (id: string) =>
    (await after.execute({ sql: 'SELECT element_type, element_id, config FROM plugin_installation_element WHERE plugin_installation_id = ? ORDER BY element_type, element_id', args: [id] })).rows.map((row) => [
      `${row.element_type}:${row.element_id}`,
      JSON.parse(String(row.config)) as unknown,
    ]);
  expect(await elements('nestjs')).toEqual([['field:total', { type: 'MONEY' }], ['service:billing', {}], ['service:orders', { options: { health: false } }]]);
  expect(await elements('zod')).toEqual([['service:billing', {}]]);
  expect(await elements('kafka')).toEqual([['event:placed', {}]]);
  expect(await elements('nats')).toEqual([['event:refunded', {}]]);
  expect(await elements('postgresql')).toEqual([['database:shop', {}]]);
  expect(await elements('valkey')).toEqual([['externalTool:cache', {}], ['service:billing', {}], ['service:orders', {}]]);
  expect((await after.execute("SELECT config FROM plugin_installation WHERE id = 'zod'")).rows[0]!.config).toBe('{"options":{"kept":true}}');
  expect((await after.execute("SELECT name FROM sqlite_master WHERE name LIKE 'plugin_installation_%' AND type = 'table' OR name LIKE '_genara_spec%'")).rows.map((row) => row.name)).toEqual(['plugin_installation_element']);
  expect((await after.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
  after.close();

  // A second start finds nothing to do.
  await prepareData();
});
