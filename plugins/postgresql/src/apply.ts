import { assertListColumnsServed, buildDatabaseFiles, definePlugin, listElements, mergeConfig, pruneMigratedDatabases, type DatabaseFile, type PluginContext } from '@genara-io/plugin-sdk';
import type { Enums } from './enums.js';
import { MIGRATION_LOCK, buildMigrateDockerfile, buildMigrateScript, buildPipeline, groupDir } from './files.js';
import { renderMigration } from './migration.js';
import { buildMigrationName, readLosses, renderTransition } from './transition.js';
import { PLUGIN_ID, pickVersion, readMajor, readSpecVersion } from './versions.js';
const PRISMA = 'genara/prisma';
const GITLAB_CI = 'genara/gitlab-ci-yml';
const DOCKERFILE = 'genara/dockerfile';

type GroupContext = Pick<PluginContext, 'specData' | 'plugins'>;

// A database genara/alembic or genara/goose migrates has its own migrations there, so it leaves its group.
const buildGroups = (ctx: GroupContext): DatabaseFile[] => pruneMigratedDatabases(ctx, buildDatabaseFiles(ctx, PLUGIN_ID));

/** Whether genara/prisma deploys this SQL with `prisma migrate deploy`: installed, with its option migrations on. */
function readPrismaMigrations(ctx: GroupContext): boolean {
  const info = ctx.plugins.get(PRISMA);
  if (!info) return false;
  const reference = ((ctx.specData.plugins ?? []) as { id: string; configuration?: unknown }[]).find((entry) => entry.id === PRISMA || entry.id === info.artifactId);
  // A prisma without the option (before 4.18.0) leaves the deploy to migrate.sh.
  return mergeConfig(info.manifest, reference?.configuration as never).options.migrations === true;
}

const readEnums = (spec: unknown): Enums => (spec as { enums?: Enums }).enums ?? {};

export default definePlugin({
  // The migrations are appended, never rendered: a sync would otherwise rewrite one the project already ran.
  async transition(ctx) {
    // A database the plugin did not serve before has no migration yet: its tables count as new, else no CREATE TABLE is ever written.
    const served = new Set(ctx.before === null ? [] : listElements({ specData: ctx.before, plugins: ctx.plugins }, PLUGIN_ID, 'database'));
    if (ctx.before !== null && served.size > 0) {
      const before = readSpecVersion(ctx, ctx.before);
      const now = readSpecVersion(ctx, ctx.specData);
      if (readMajor(before) !== readMajor(now)) {
        ctx.log(
          'warn',
          `PostgreSQL ${before} -> ${now} is a major upgrade: CloudNativePG stops the whole cluster for pg_upgrade, ` +
            'then take a new base backup under a new barman serverName; an older major cannot come back.',
        );
      }
    }
    for (const group of buildGroups(ctx)) {
      const folder = `${groupDir(group.name)}/migrations`;
      if (ctx.before === null || !group.databaseIds.some((id) => served.has(id))) {
        await ctx.workspace.write(`${folder}/0_init/migration.sql`, renderMigration(group.databaseIds, ctx.specData.tables ?? {}, readEnums(ctx.specData)));
        continue;
      }
      const tablesBefore = Object.fromEntries(Object.entries(ctx.before.tables ?? {}).filter(([, table]) => served.has(table.databaseId)));
      const sql = renderTransition(group.databaseIds, tablesBefore, ctx.specData.tables ?? {}, readEnums(ctx.before), readEnums(ctx.specData));
      if (sql === '') continue;
      const path = `${folder}/${buildMigrationName(ctx.specData.updatedAt, sql)}/migration.sql`;
      await ctx.workspace.write(path, sql);
      for (const loss of readLosses(sql)) ctx.log('warn', `${path}: ${loss} Copy what you need above that statement before the migration runs.`);
    }
  },

  async apply(ctx) {
    const groups = buildGroups(ctx);
    if (groups.length === 0) return;
    assertListColumnsServed(ctx.specData, ctx.plugins, groups.flatMap((group) => group.databaseIds));
    const single = groups.length === 1;
    const viaPrisma = readPrismaMigrations(ctx);
    const version = pickVersion(ctx.config.options.version);
    for (const group of groups) {
      const dir = groupDir(group.name);
      await ctx.workspace.write(`${dir}/schema.sql`, `${renderMigration(group.databaseIds, ctx.specData.tables ?? {}, readEnums(ctx.specData))}\n`);
      await ctx.workspace.write(`${dir}/migrations/migration_lock.toml`, MIGRATION_LOCK);
      // With Prisma's deploy the image and the script are its; this plugin writes the SQL only.
      if (viaPrisma) continue;
      await ctx.workspace.write(`${dir}/migrate.sh`, buildMigrateScript(group.name, group.members, single));
      await ctx.workspace.write(`${dir}/Dockerfile.migrate`, buildMigrateDockerfile(group.name, version));
      // The image needs a registry pipeline to push to; without genara/dockerfile there is none.
      if (ctx.plugins.has(GITLAB_CI)) await ctx.workspace.write(`${dir}/.gitlab-ci.yml`, buildPipeline(group.name, ctx.plugins.has(DOCKERFILE), version));
    }
    ctx.log('info', `${groups.length} PostgreSQL ${version} database(s): ${groups.map((group) => `${group.name} (${group.members.join(', ')})`).join(', ')}`);
  },
});
