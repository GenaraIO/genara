import type { Client, InValue } from '@libsql/client';
import { migrateSpec12To13 } from '@genara-io/model';
import { hasTable } from './split-db';

// The local database before spec 13 kept workflows, processes and the roles of an endpoint in its own columns. The
// migration that drops them is plain SQL; what they meant is read before it runs and written into the tables of spec 13
// after it (docs/design/connections.md, "Migration 12 → 13").

type Row = Record<string, unknown>;

/** What one project held before spec 13: enough of a spec 12 for migrateSpec12To13, and the rows to update after. */
export type LegacyProject = { id: string; spec: Record<string, unknown>; installations: { id: string; pluginId: string; config: unknown }[] };

const json = (value: unknown, fallback: unknown): unknown => {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const hasColumn = async (client: Client, table: string, column: string): Promise<boolean> =>
  (await client.execute(`PRAGMA table_info("${table}")`)).rows.some((row) => row.name === column);

const rowsOf = async (client: Client, sql: string, projectId: string): Promise<Row[]> =>
  (await client.execute({ sql, args: [projectId] })).rows as unknown as Row[];

const byId = (rows: Row[], shape: (row: Row) => Row): Record<string, Row> => Object.fromEntries(rows.map((row) => [String(row.id), shape(row)]));

/** The allow list a spec 12 export carried for one endpoint: its roles, and "any signed-in caller" or the deny-all marker. */
function allowListOf(endpoints: Row[]): Record<string, Row> {
  const entries: Record<string, Row> = {};
  for (const endpoint of endpoints) {
    const id = String(endpoint.id);
    for (const role of (json(endpoint.allowed_roles, []) as unknown[]).filter((value): value is string => typeof value === 'string')) {
      entries[`${id}~ROLE~${role}`] = { endpointId: id, actorType: 'ROLE', actorRef: role, allowed: true };
    }
    const authenticated = endpoint.authenticated_access;
    if (authenticated !== null && authenticated !== undefined) {
      entries[`${id}~AUTHENTICATED`] = { endpointId: id, actorType: 'AUTHENTICATED', actorRef: '*', allowed: authenticated === 1 || authenticated === true };
    }
  }
  return entries;
}

/** Every project of a database still on spec 12, read before the migration that drops its tables; undefined for one on 13. */
export async function readLegacyProjects(client: Client): Promise<LegacyProject[] | undefined> {
  if (!(await hasTable(client, 'workflow')) || !(await hasTable(client, 'process'))) return undefined;
  const roles = await hasColumn(client, 'endpoint', 'allowed_roles');
  // The short name came with a later migration; an older project goes by its id.
  const slug = (await hasColumn(client, 'project', 'slug')) ? 'slug' : 'id AS slug';
  const projects = (await client.execute(`SELECT id, name, ${slug} FROM project`)).rows as unknown as Row[];
  const legacy: LegacyProject[] = [];
  for (const project of projects) {
    const id = String(project.id);
    const named = (row: Row): Row => ({ id: row.id, name: row.name });
    const services = await rowsOf(client, 'SELECT id, name FROM service WHERE project_id = ?', id);
    const endpoints = await rowsOf(
      client,
      `SELECT id, service_id, name, method, path${roles ? ', allowed_roles, authenticated_access' : ''} FROM endpoint WHERE project_id = ?`,
      id,
    );
    const processes = await rowsOf(client, 'SELECT id, service_id, name, description FROM process WHERE project_id = ?', id);
    const workflows = await rowsOf(client, 'SELECT id, name, description, elements, connectors FROM workflow WHERE project_id = ?', id);
    // A plugin that was switched off is no longer installed after the update: its groups shape nothing.
    const installations = await rowsOf(client, 'SELECT id, plugin_id, config FROM plugin_installation WHERE project_id = ? AND enabled', id);
    const spec = {
      id,
      name: project.name,
      slug: project.slug,
      services: byId(services, named),
      endpoints: byId(endpoints, (row) => ({ id: row.id, name: row.name, method: row.method, path: row.path, serviceId: row.service_id })),
      processes: byId(processes, (row) => ({ id: row.id, name: row.name, description: row.description ?? '', serviceId: row.service_id })),
      workflows: byId(workflows, (row) => ({
        id: row.id,
        name: row.name,
        description: row.description ?? '',
        elements: json(row.elements, {}),
        connectors: json(row.connectors, {}),
      })),
      accessControlAllowList: roles ? allowListOf(endpoints) : {},
      databases: byId(await rowsOf(client, 'SELECT id, name FROM database WHERE project_id = ?', id), named),
      externalTools: byId(await rowsOf(client, 'SELECT id, name FROM external_tool WHERE project_id = ?', id), named),
      cronJobs: byId(await rowsOf(client, 'SELECT id, name FROM cron_job WHERE project_id = ?', id), named),
      events: byId(await rowsOf(client, 'SELECT id, name FROM event WHERE project_id = ?', id), named),
      plugins: installations.map((row) => ({ id: String(row.plugin_id), version: '0.0.0', enabled: true, serviceIds: [], configuration: json(row.config, {}) })),
    };
    legacy.push({ id, spec, installations: installations.map((row) => ({ id: String(row.id), pluginId: String(row.plugin_id), config: json(row.config, {}) })) });
  }
  return legacy;
}

/** Holds what was read of spec 12 from before the first migration until it is written as spec 13, should the process end in between. */
const PENDING = '_genara_spec12';

/** Remembers the projects of a database on spec 12 in the database itself. What an earlier start remembered stays: it read more. */
export async function rememberLegacyProjects(client: Client): Promise<void> {
  const projects = await readLegacyProjects(client);
  if (!projects) return;
  await client.batch(
    [
      `CREATE TABLE IF NOT EXISTS ${PENDING} (project_id TEXT PRIMARY KEY, project TEXT NOT NULL)`,
      ...projects.map((project) => ({ sql: `INSERT OR IGNORE INTO ${PENDING} (project_id, project) VALUES (?, ?)`, args: [project.id, JSON.stringify(project)] })),
    ],
    'write',
  );
}

export const hasRememberedProjects = (client: Client): Promise<boolean> => hasTable(client, PENDING);

/** Writes the remembered projects as spec 13, each one once, and forgets them. Returns the log lines. */
export async function convertRememberedProjects(client: Client): Promise<string[]> {
  if (!(await hasRememberedProjects(client))) return [];
  const { rows } = await client.execute(`SELECT project FROM ${PENDING}`);
  const log = await writeSpec13(client, rows.map((row) => JSON.parse(String(row.project)) as LegacyProject));
  await client.execute(`DROP TABLE ${PENDING}`);
  return log;
}

type Ref = { type: string; id: string; endpointKey?: string };
type Spec13Parts = {
  connections?: Record<string, { from: Ref; to: Ref; access?: string }>;
  actors?: Record<string, { name: string; description?: string; identity: { kind: string; role?: string } }>;
  workloads?: Record<string, { name: string; description?: string; serviceIds: string[] }>;
  flows?: Record<string, { nodes: unknown; edges: unknown }>;
  plugins?: { configuration?: unknown }[];
};

/** Writes what spec 13 makes of each project into its tables, after the migration created them. Returns the log lines. */
async function writeSpec13(client: Client, projects: LegacyProject[]): Promise<string[]> {
  const log: string[] = [];
  const now = new Date().toISOString();
  for (const project of projects) {
    const { spec, log: lines } = migrateSpec12To13(project.spec);
    const parts = spec as Spec13Parts;
    log.push(...lines.map((line) => `${String(project.spec.name)}: ${line}`));
    const statements: { sql: string; args: InValue[] }[] = [];
    for (const [id, actor] of Object.entries(parts.actors ?? {})) {
      statements.push({
        sql: 'INSERT OR IGNORE INTO actor (id, project_id, name, description, identity, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [id, project.id, actor.name, actor.description ?? null, actor.identity.kind, actor.identity.role ?? null, now, now],
      });
    }
    for (const [id, connection] of Object.entries(parts.connections ?? {})) {
      const { from, to } = connection;
      statements.push({
        sql: 'INSERT OR IGNORE INTO connection (id, project_id, from_type, from_id, from_endpoint_key, to_type, to_id, to_endpoint_key, access, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [id, project.id, from.type, from.id, from.endpointKey ?? null, to.type, to.id, to.endpointKey ?? null, connection.access ?? null, now, now],
      });
    }
    for (const [id, workload] of Object.entries(parts.workloads ?? {})) {
      statements.push({
        sql: 'INSERT OR IGNORE INTO workload (id, project_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        args: [id, project.id, workload.name, workload.description ?? null, now, now],
      });
      for (const serviceId of workload.serviceIds) statements.push({ sql: 'INSERT OR IGNORE INTO workload_service (workload_id, service_id) VALUES (?, ?)', args: [id, serviceId] });
    }
    for (const [id, flow] of Object.entries(parts.flows ?? {})) {
      statements.push({ sql: 'UPDATE flow SET nodes = ?, edges = ? WHERE id = ? AND project_id = ?', args: [JSON.stringify(flow.nodes), JSON.stringify(flow.edges), id, project.id] });
    }
    // The groups option left the configuration of genara/nestjs and genara/commander: the installations follow in order.
    project.installations.forEach((installation, index) => {
      const configuration = parts.plugins?.[index]?.configuration;
      if (configuration !== undefined && JSON.stringify(configuration) !== JSON.stringify(installation.config)) {
        statements.push({ sql: 'UPDATE plugin_installation SET config = ? WHERE id = ?', args: [JSON.stringify(configuration), installation.id] });
      }
    });
    statements.push({ sql: `DELETE FROM ${PENDING} WHERE project_id = ?`, args: [project.id] });
    await client.batch(statements, 'write');
  }
  return log;
}
