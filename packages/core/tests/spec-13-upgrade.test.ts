import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { connectionIdOf } from '@genara-io/model';
import { useDataDir } from './use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-spec-13-upgrade-'));
useDataDir(dir);

const { prepareData } = await import('../src/server/data');

// The migration that takes the workflows away; the database below stands where the one before it left it.
const FOLDER = resolve(import.meta.dir, '../../../databases/project-db/prisma/migrations');
const SPEC_13 = readdirSync(FOLDER).filter((name) => name.endsWith('_genara_817c26dc'))[0]!;
const at = '2026-12-01T00:00:00.000Z';

test('a database on spec 12 becomes spec 13 on start: connections, actors, workloads, flows and plugin options', async () => {
  // The one file every installation had before the split; the start makes project-db of it.
  const client = createClient({ url: `file:${join(dir, 'genara-db.db')}` });
  await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const name of readdirSync(FOLDER).filter((entry) => entry < SPEC_13).sort()) {
    await client.executeMultiple(readFileSync(join(FOLDER, name, 'migration.sql'), 'utf8'));
    await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
  }
  const rows: [string, unknown[]][] = [
    ['INSERT INTO project (id, name, slug, folder_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', ['p1', 'Shop', 'shop', '/tmp/shop', at, at]],
    ['INSERT INTO service (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['s-user', 'p1', 'user', at, at]],
    ['INSERT INTO service (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['s-web', 'p1', 'web', at, at]],
    ['INSERT INTO endpoint (id, project_id, service_id, name, method, path, allowed_roles, authenticated_access, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ['e-me', 'p1', 's-user', 'me', 'GET', '/me', '["admin"]', 0, at, at]],
    ['INSERT INTO endpoint (id, project_id, service_id, name, method, path, allowed_roles, authenticated_access, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ['e-page', 'p1', 's-web', 'page', 'GET', '/', '[]', null, at, at]],
    ['INSERT INTO process (id, project_id, service_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ['p-sync', 'p1', 's-user', 'Sync', '', at, at]],
    [
      'INSERT INTO workflow (id, project_id, name, description, elements, connectors, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        'w1', 'p1', 'Visit', '',
        JSON.stringify({ a: { type: 'actor', name: 'World', position: { x: 0, y: 0 } }, b: { type: 'endpoint', endpointId: 'e-page', position: { x: 200, y: 0 } }, c: { type: 'endpoint', endpointId: 'e-me', position: { x: 400, y: 0 } } }),
        JSON.stringify({ k1: { originId: 'a', destinationId: 'b' }, k2: { originId: 'b', destinationId: 'c' } }),
        at, at,
      ],
    ],
    [
      'INSERT INTO plugin_installation (id, project_id, plugin_id, enabled, config, service_ids, cron_job_ids, database_ids, tool_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ['i1', 'p1', 'genara/nestjs', 1, JSON.stringify({ rules: {}, options: { health: true, groups: [{ name: 'core', serviceIds: ['s-user', 's-web'] }] } }), '[]', '[]', '[]', '[]', at, at],
    ],
    [
      'INSERT INTO plugin_installation (id, project_id, plugin_id, enabled, config, service_ids, cron_job_ids, database_ids, tool_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ['i-off', 'p1', 'genara/commander', 0, JSON.stringify({ rules: {}, options: { groups: [{ name: 'tools', serviceIds: ['s-web'] }] } }), '["s-web"]', '[]', '[]', '[]', at, at],
    ],
  ];
  for (const [sql, args] of rows) await client.execute({ sql, args: args as never });
  client.close();

  await prepareData();

  const after = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
  const all = async (sql: string) => (await after.execute(sql)).rows as unknown as Record<string, unknown>[];
  expect((await all("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('workflow', 'process')"))).toEqual([]);
  expect((await all('SELECT id, name FROM service_function')).map((row) => [row.id, row.name])).toEqual([['p-sync', 'Sync']]);
  const actors = await all('SELECT name, identity, role FROM actor ORDER BY name');
  expect(actors.map((row) => [row.name, row.identity, row.role])).toEqual([['Signed in', 'authenticated', null], ['World', 'public', null], ['admin', 'role', 'admin']]);
  const connections = await all('SELECT id, from_type, to_type, to_id FROM connection');
  expect(connections.map((row) => row.id)).toContain(connectionIdOf({ type: 'endpoint', id: 'e-page' }, { type: 'endpoint', id: 'e-me' }));
  // The stored role became a connection from its actor, no flow draws it.
  expect(connections.filter((row) => row.from_type === 'actor' && row.to_id === 'e-me')).toHaveLength(1);
  const [flow] = await all("SELECT nodes, edges FROM flow WHERE id = 'w1'");
  expect(Object.keys(JSON.parse(String(flow!.edges))).sort()).toEqual(['k1', 'k2']);
  expect(Object.values(JSON.parse(String(flow!.nodes)) as { ref: { type: string } }[]).map((node) => node.ref.type).sort()).toEqual(['actor', 'endpoint', 'endpoint']);
  expect((await all("SELECT name FROM pragma_table_info('endpoint') WHERE name IN ('deny_all', 'authenticated_access')"))).toEqual([]);
  expect((await all('SELECT w.name, s.service_id FROM workload w JOIN workload_service s ON s.workload_id = w.id ORDER BY s.service_id')).map((row) => [row.name, row.service_id])).toEqual([['core', 's-user'], ['core', 's-web']]);
  expect(JSON.parse(String((await all("SELECT config FROM plugin_installation WHERE id = 'i1'"))[0]!.config))).toEqual({ rules: {}, options: { health: true } });
  // What was switched off is no installation: it goes with the services it had chosen.
  expect((await all('SELECT id FROM plugin_installation')).map((row) => row.id)).toEqual(['i1']);
  expect((await all('SELECT element_id FROM plugin_installation_element ORDER BY element_id')).map((row) => row.element_id)).toEqual(['s-user', 's-web']);
  expect(await all('PRAGMA foreign_key_check')).toEqual([]);
  after.close();

  // A second start finds nothing to do.
  await prepareData();
});
