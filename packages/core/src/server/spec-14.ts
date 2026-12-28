import type { Client } from '@libsql/client';
import { migrateSpec13To14, type PluginElement, type Spec13, type Spec13Plugin } from '@genara-io/model';
import { hasTable } from './split-db';
import { parseJson, readRows, type Row } from './rows';

// Before spec 14 an empty list of a plugin meant "all" to one plugin and "none" to the next. The migration that drops the lists is
// plain SQL and copies only what they name; what an empty one meant is written out after it (docs/design/applies-to.md, "From 13 to 14").

/** Holds the plugins as spec 13 stored them until they are written as spec 14, should the process end in between. */
const PENDING = '_genara_spec13';

type StoredPlugin = { id: string; projectId: string; plugin: Spec13Plugin };

const LISTS = { serviceIds: ['service', 'service_id'], databaseIds: ['database', 'database_id'], cronJobIds: ['cron_job', 'cron_job_id'], toolIds: ['tool', 'external_tool_id'] } as const;

/** Remembers the plugins of a database that still has the lists, in the database itself; asked before each migration, so the last answer counts. */
export async function rememberPlugins(client: Client): Promise<void> {
  if (!(await hasTable(client, 'plugin_installation_service'))) return;
  const rows = await readRows(client, 'SELECT * FROM plugin_installation');
  const plugins = new Map(
    rows.map((row): [string, StoredPlugin] => [
      String(row.id),
      {
        id: String(row.id),
        projectId: String(row.project_id),
        plugin: {
          id: String(row.plugin_id),
          version: String(row.version),
          enabled: !('enabled' in row) || Boolean(row.enabled),
          serviceIds: [], databaseIds: [], cronJobIds: [], toolIds: [],
          serviceConfiguration: parseJson(row.service_config, {}) as Spec13Plugin['serviceConfiguration'],
          refinements: parseJson(row.refinements, []) as Spec13Plugin['refinements'],
        },
      },
    ]),
  );
  for (const [list, [table, column]] of Object.entries(LISTS) as [keyof typeof LISTS, (typeof LISTS)[keyof typeof LISTS]][]) {
    for (const row of await readRows(client, `SELECT plugin_installation_id, ${column} FROM plugin_installation_${table}`)) {
      plugins.get(String(row.plugin_installation_id))?.plugin[list]!.push(String(row[column]));
    }
  }
  await client.batch(
    [
      `CREATE TABLE IF NOT EXISTS ${PENDING} (installation_id TEXT PRIMARY KEY, stored TEXT NOT NULL)`,
      `DELETE FROM ${PENDING}`,
      ...[...plugins.values()].map((stored) => ({ sql: `INSERT INTO ${PENDING} (installation_id, stored) VALUES (?, ?)`, args: [stored.id, JSON.stringify(stored)] })),
    ],
    'write',
  );
}

export const hasRememberedPlugins = (client: Client): Promise<boolean> => hasTable(client, PENDING);

const indexRows = (rows: Row[], shape: (row: Row) => Row = () => ({})): Record<string, Row> => Object.fromEntries(rows.map((row) => [String(row.id), shape(row)]));

/** What migrateSpec13To14 reads of a project, from its tables as they are now. */
async function readProjectSpec(client: Client, projectId: string, plugins: Spec13Plugin[]): Promise<Spec13> {
  const read = (columns: string, table: string): Promise<Row[]> => readRows(client, `SELECT id, ${columns} FROM ${table} WHERE project_id = ? ORDER BY created_at, id`, projectId);
  const owned = (row: Row): Row => ({ serviceId: row.service_id });
  return {
    services: indexRows(await read('name', 'service')),
    databases: indexRows(await read('kind, engine', 'database'), (row) => ({ kind: row.kind, engine: row.engine })),
    events: indexRows(await read('name', 'event')),
    cronJobs: indexRows(await read('name', 'cron_job')),
    externalTools: indexRows(await read('name', 'external_tool')),
    fields: indexRows(await read('name', 'field')),
    endpoints: indexRows(await read('service_id', 'endpoint'), owned),
    functions: indexRows(await read('service_id', 'service_function'), owned),
    connections: indexRows(await read('from_type, from_id, to_type, to_id, access', 'connection'), (row) => ({
      from: { type: row.from_type, id: row.from_id },
      to: { type: row.to_type, id: row.to_id },
      ...(row.access ? { access: row.access } : {}),
    })),
    plugins,
  } as unknown as Spec13;
}

/** Writes the elements of the remembered plugins, all of them or none, and forgets them. Returns the log lines. */
export async function convertRememberedPlugins(client: Client): Promise<string[]> {
  if (!(await hasRememberedPlugins(client))) return [];
  const stored = (await readRows(client, `SELECT stored FROM ${PENDING} ORDER BY rowid`)).map((row) => JSON.parse(String(row.stored)) as StoredPlugin);
  // One that was switched off left the tables with an earlier migration.
  const left = new Set((await readRows(client, 'SELECT id FROM plugin_installation')).map((row) => String(row.id)));
  const log: string[] = [];
  const statements: Parameters<Client['batch']>[0] = [];
  for (const projectId of new Set(stored.map((entry) => entry.projectId))) {
    const installed = stored.filter((entry) => entry.projectId === projectId && left.has(entry.id));
    const { spec, log: lines } = migrateSpec13To14(await readProjectSpec(client, projectId, installed.map((entry) => entry.plugin)));
    log.push(...lines);
    (spec.plugins as { appliesTo: PluginElement[] }[]).forEach(({ appliesTo }, index) => {
      statements.push({ sql: 'DELETE FROM plugin_installation_element WHERE plugin_installation_id = ?', args: [installed[index]!.id] });
      for (const { type, id, configuration } of appliesTo) {
        statements.push({
          sql: 'INSERT INTO plugin_installation_element (plugin_installation_id, element_type, element_id, config) VALUES (?, ?, ?, ?)',
          args: [installed[index]!.id, type, id, JSON.stringify(configuration ?? {})],
        });
      }
    });
  }
  await client.batch([...statements, `DROP TABLE ${PENDING}`], 'write');
  return log;
}
