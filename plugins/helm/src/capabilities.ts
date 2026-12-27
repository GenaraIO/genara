import { buildDatabaseFiles, mergeConfig, pruneMigratedDatabases, type AppWorkload, type DatabaseFile, type Graph, type PhysicalResource, type PluginContext } from '@genara-io/plugin-sdk';

export const MIGRATIONS_PLUGIN = 'genara/prisma';
export const GOOSE_PLUGIN = 'genara/goose';
export const ALEMBIC_PLUGIN = 'genara/alembic';
export const POSTGRESQL_PLUGIN = 'genara/postgresql';

export type ChartWorkload = AppWorkload;
/** A database with whether a migrations plugin built its migrate image, and which one: Prisma's, goose's, Alembic's or the psql one of genara/postgresql. */
export type ChartDatabase = PhysicalResource & { migrate: boolean; runner: 'prisma' | 'goose' | 'alembic' | 'psql' };
export type PostgresSettings = { backup: boolean; backupHour: number; retentionDays: number; certificates: 'cnpg' | 'openbao'; version: string };
/** What the options say about the platform the chart runs on; undefined is not set. */
export type PlatformSettings = Partial<Record<'imageRegistry' | 'imagePullSecret' | 'gatewayName' | 'gatewayNamespace' | 'otlpEndpoint', string>>;
export type ChartModel = Omit<Graph, 'workloads' | 'databases'> & {
  /** What building the app graph merged that a person should see. */
  warnings: string[];
  workloads: ChartWorkload[];
  databases: ChartDatabase[];
  postgres: PostgresSettings;
  platform: PlatformSettings;
};

const intOption = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;

// The versions genara/postgresql offers; CloudNativePG publishes <version>-standard-trixie for each (ghcr.io, read 2026-12-10).
export const POSTGRES_VERSIONS = ['15.20', '16.16', '17.12', '18.7', '19.0'];
export const DEFAULT_POSTGRES_VERSION = '17.12';

/** The option version of genara/postgresql; without the plugin, or with a value it does not offer, 17.12. */
export function readPostgresVersion(ctx: Pick<PluginContext, 'specData' | 'plugins'>): string {
  const info = ctx.plugins.get(POSTGRESQL_PLUGIN);
  if (!info) return DEFAULT_POSTGRES_VERSION;
  const reference = ((ctx.specData.plugins ?? []) as { id: string; configuration?: unknown }[]).find((entry) => entry.id === POSTGRESQL_PLUGIN || entry.id === info.artifactId);
  const version = mergeConfig(info.manifest, reference?.configuration as never).options.version;
  return typeof version === 'string' && POSTGRES_VERSIONS.includes(version) ? version : DEFAULT_POSTGRES_VERSION;
}

function postgresSettingsOf(ctx: PluginContext): PostgresSettings {
  const options = ctx.config.options;
  return {
    backup: options.postgresBackup === true,
    backupHour: intOption(options.postgresBackupHour, 3, 0, 23),
    retentionDays: intOption(options.postgresBackupRetentionDays, 30, 1, 3650),
    certificates: options.postgresCertificates === 'openbao' ? 'openbao' : 'cnpg',
    version: readPostgresVersion(ctx),
  };
}

function readPlatformSettings(ctx: PluginContext): PlatformSettings {
  const read = (key: keyof PlatformSettings): string | undefined => String(ctx.config.options[key] ?? '').trim() || undefined;
  return {
    imageRegistry: read('imageRegistry'),
    imagePullSecret: read('imagePullSecret'),
    gatewayName: read('gatewayName'),
    gatewayNamespace: read('gatewayNamespace'),
    otlpEndpoint: read('otlpEndpoint'),
  };
}

export function foldersWritten(ctx: PluginContext, pluginId: string, pattern: RegExp): Set<string> {
  const report = ctx.plugins.get(pluginId)?.report;
  const names = new Set<string>();
  if (!report) return names;
  for (const path of [...report.created, ...report.modified]) {
    const match = pattern.exec(path);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

export function chartModelOf(ctx: PluginContext, graph: Omit<Graph, 'workloads'> & { workloads: AppWorkload[]; warnings: string[] }): ChartModel {
  // The database folder of databases/<name>/Dockerfile.migrate.
  const migrate = foldersWritten(ctx, MIGRATIONS_PLUGIN, /^databases\/([^/]+)\/Dockerfile\.migrate$/);
  // The same file, written by genara/goose: its Go runner instead of Prisma's image.
  const goose = foldersWritten(ctx, GOOSE_PLUGIN, /^databases\/([^/]+)\/Dockerfile\.migrate$/);
  // And by genara/alembic: Alembic and grants.py in a Python image.
  const alembic = foldersWritten(ctx, ALEMBIC_PLUGIN, /^databases\/([^/]+)\/Dockerfile\.migrate$/);
  // And by genara/postgresql when Prisma does not deploy: migrate.sh with psql in a small image.
  const psql = foldersWritten(ctx, POSTGRESQL_PLUGIN, /^databases\/([^/]+)\/Dockerfile\.migrate$/);
  return {
    ...graph,
    databases: graph.databases.map((database) => ({
      ...database,
      migrate: migrate.has(database.name) || goose.has(database.name) || alembic.has(database.name) || psql.has(database.name),
      runner: goose.has(database.name) ? 'goose' : alembic.has(database.name) ? 'alembic' : psql.has(database.name) ? 'psql' : 'prisma',
    })),
    postgres: postgresSettingsOf(ctx),
    platform: readPlatformSettings(ctx),
  };
}

/** The PostgreSQL databases of genara/postgresql: one per group; a database genara/alembic or genara/goose migrates stays on its own. */
export function listPostgresFiles(ctx: PluginContext): DatabaseFile[] {
  return ctx.plugins.has(POSTGRESQL_PLUGIN) ? pruneMigratedDatabases(ctx, buildDatabaseFiles(ctx, POSTGRESQL_PLUGIN)) : [];
}
