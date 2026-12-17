import { buildAppGraph, buildDatabaseFiles, databaseLayout, definePlugin, mergeDatabaseFiles, pruneMigratedDatabases, type AppWorkload, type DatabaseFile, type PluginContext } from '@genara-io/plugin-sdk';
// Reuses the platform backend's derivation even though the two CONFLICT as installed plugins.
// That is the point rather than an oversight: the litmus test only means something if both
// backends read the same graph — same ports, same edges, same database capability. What the
// manifest forbids is having both backends in one stack, not sharing the code that decides what a
// backend has to deliver.
import { COMPOSE_ROOT, composeFile, envExample, guarantees, readme, refusals, type SqliteFile } from './compose.js';

import {
  POSTGRESQL_PLUGIN,
  MONOLITH_SQLITE,
  SQLITE_PLUGIN,
  buildMonolithCompose,
  buildMonolithEnv,
  buildMonolithGuarantees,
  buildMonolithPlan,
  buildMonolithReadme,
} from './monolith.js';

import { writeTools } from './tools.js';

export { COMPOSE_ROOT, guarantees, refusals } from './compose.js';
export { ENV_FILE, README_FILE, TOOLS_FILE, escapeDollars } from './tools.js';

const PRISMA_PLUGIN = 'genara/prisma';
const MONGODB_PLUGIN = 'genara/mongodb';
// The database folder of databases/<name>/Dockerfile.migrate (PostgreSQL: Prisma's image, or the psql one of io.genara.postgresql).
const MIGRATE_IMAGE = /^databases\/([^/]+)\/Dockerfile\.migrate$/;
// The database folder of databases/<name>/migrate.mjs (MongoDB, io.genara.mongodb's own script).
const MIGRATE_SCRIPT = /^databases\/([^/]+)\/migrate\.mjs$/;
const ALEMBIC_PLUGIN = 'genara/alembic';
// The database folder of databases/<name>/alembic.ini (PostgreSQL migrated by io.genara.alembic).
const ALEMBIC_INI = /^databases\/([^/]+)\/alembic\.ini$/;

const GOOSE_PLUGIN = 'genara/goose';
// The database folder of databases/<name>/Dockerfile.migrate when io.genara.goose wrote it (its Go runner).
const GOOSE_IMAGE = /^databases\/([^/]+)\/Dockerfile\.migrate$/;

function written(ctx: PluginContext, pluginId: string, pattern: RegExp): string[] {
  const report = ctx.plugins.get(pluginId)?.report;
  return (report ? [...report.created, ...report.modified] : []).flatMap((path) => pattern.exec(path)?.[1] ?? []);
}

/** Databases with a migrate step, measured from what the migrations plugins wrote, like the helm chart does. */
function migratingDatabases(ctx: PluginContext): Set<string> {
  return new Set([...written(ctx, PRISMA_PLUGIN, MIGRATE_IMAGE), ...written(ctx, POSTGRESQL_PLUGIN, MIGRATE_IMAGE), ...written(ctx, MONGODB_PLUGIN, MIGRATE_SCRIPT), ...written(ctx, ALEMBIC_PLUGIN, ALEMBIC_INI), ...written(ctx, GOOSE_PLUGIN, GOOSE_IMAGE)]);
}

/** The databases of io.genara.postgresql and io.genara.mongodb: one per group; a database io.genara.alembic or io.genara.goose migrates stays on its own. */
function listDatabaseFiles(ctx: PluginContext): DatabaseFile[] {
  const postgres = ctx.plugins.has(POSTGRESQL_PLUGIN) ? pruneMigratedDatabases(ctx, buildDatabaseFiles(ctx, POSTGRESQL_PLUGIN)) : [];
  const mongo = ctx.plugins.has(MONGODB_PLUGIN) ? buildDatabaseFiles(ctx, MONGODB_PLUGIN, 'collection') : [];
  return [...postgres, ...mongo];
}

/** A file of genara/sqlite with the apps that reach it: a grouped service is mounted in its app, at the highest level of its members. */
function buildSqliteFile(file: DatabaseFile, workloads: AppWorkload[]): SqliteFile {
  const levels = new Map<string, string>();
  for (const service of file.services) {
    const app = workloads.find((workload) => workload.serviceIds.includes(service.serviceId))?.name;
    if (app !== undefined && levels.get(app) !== 'readwrite') levels.set(app, service.level);
  }
  return { name: file.name, members: file.members, services: [...levels.keys()].sort(), unenforced: levels.size > 1 || [...levels.values()].includes('read') };
}

/** The services, their databases and migrate steps as docker-compose.yaml. */
async function writeServices(ctx: PluginContext): Promise<void> {
  // A group of io.genara.postgresql or io.genara.mongodb is one database: one container, one URL.
  const files = listDatabaseFiles(ctx);
  const graph = mergeDatabaseFiles(buildAppGraph(ctx), files);
  for (const warning of graph.warnings) ctx.log('warn', warning);
  // Services that share an app share its environment: two values for one variable stop the run.
  const conflicts = graph.findings.filter((finding) => finding.code === 'ERR_APP_ENV_CONFLICT');
  if (conflicts.length > 0) throw new Error(conflicts.map((finding) => finding.message).join('; '));
  if (graph.workloads.length === 0) {
    ctx.log('info', 'no services in the specification — nothing to compose');
    return;
  }

  const acknowledged = ctx.config.options.acknowledgeDowngrade === true;
  // The whole project as one app: genara/nestjs with a group of every service, in services/<group>.
  const monolith = graph.workloads.length === 1 && graph.workloads[0]!.grouped;
  const layout = monolith ? mergeDatabaseFiles({ databases: databaseLayout(ctx.specData), workloads: [] }, files).databases : [];
  // The databases of genara/sqlite are files, not containers (it conflicts with io.genara.postgresql, so the graph holds none of them): each file is passed on with the apps that reach it.
  const sqlite: SqliteFile[] = ctx.plugins.has(SQLITE_PLUGIN) ? buildDatabaseFiles(ctx, SQLITE_PLUGIN).map((file) => buildSqliteFile(file, graph.workloads)) : [];
  const serverless = !ctx.plugins.has(POSTGRESQL_PLUGIN) && !ctx.plugins.has(MONGODB_PLUGIN) && (sqlite.length > 0 || ctx.plugins.has(MONOLITH_SQLITE));
  const checks = monolith ? buildMonolithGuarantees(graph, layout, acknowledged, serverless) : guarantees(graph, acknowledged, sqlite);
  const refused = refusals(checks);

  // The acceptance criterion, and it is a throw rather than a warning on purpose: a warning in a
  // log is read once, by whoever happened to be watching. The refusal has to be the outcome, not
  // an annotation on a successful one.
  if (refused.length > 0) {
    throw new Error(
      `compose cannot deliver ${refused.length} declared guarantee(s): ` +
        `${refused.map((check) => check.guarantee).join(', ')}. ` +
        `Set the option acknowledgeDowngrade to export anyway — the downgrade is then documented ` +
        `in the output instead of being silent.`,
    );
  }

  for (const check of checks.filter((entry) => entry.verdict !== 'met')) {
    ctx.log('warn', `${check.guarantee}: ${check.verdict} — ${check.note}`);
  }

  if (monolith) {
    const installed = new Set(ctx.plugins.all().map((info) => info.manifest.id));
    const sqliteFiles = installed.has(SQLITE_PLUGIN) ? buildDatabaseFiles(ctx, SQLITE_PLUGIN).map((file) => ({ name: file.name, members: file.members })) : [];
    const plan = buildMonolithPlan(graph, layout, installed, sqliteFiles, new Set(written(ctx, POSTGRESQL_PLUGIN, MIGRATE_IMAGE)));
    await ctx.workspace.write(`${COMPOSE_ROOT}/docker-compose.yaml`, buildMonolithCompose(plan, checks));
    await ctx.workspace.write(`${COMPOSE_ROOT}/.env.example`, buildMonolithEnv(plan));
    await ctx.workspace.write(`${COMPOSE_ROOT}/README.md`, buildMonolithReadme(graph, plan, checks));
    return;
  }

  const migrating = migratingDatabases(ctx);
  const runners = { alembic: new Set(written(ctx, ALEMBIC_PLUGIN, ALEMBIC_INI)), goose: new Set(written(ctx, GOOSE_PLUGIN, GOOSE_IMAGE)), psql: new Set(written(ctx, POSTGRESQL_PLUGIN, MIGRATE_IMAGE)) };
  await ctx.workspace.write(`${COMPOSE_ROOT}/docker-compose.yaml`, composeFile(graph, checks, migrating, runners, sqlite));

  await ctx.workspace.write(`${COMPOSE_ROOT}/.env.example`, envExample(graph));
  await ctx.workspace.write(`${COMPOSE_ROOT}/README.md`, readme(graph, checks, migrating, runners, sqlite));
}

export default definePlugin({
  async apply(ctx) {
    await writeServices(ctx);
    await writeTools(ctx);
  },
});
