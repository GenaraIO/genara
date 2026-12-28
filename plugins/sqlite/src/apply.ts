import { assertListColumnsServed, buildDatabaseFiles, definePlugin, listElements, mergeConfig, type PluginContext } from '@genara-io/plugin-sdk';
import type { Enums } from './enums.js';
import { MIGRATION_LOCK, buildMigrateDockerfile, buildMigrateScript, groupDir, migrationsDir } from './files.js';
import { renderMigration } from './migration.js';
import { buildMigrationName, readLosses, renderTransition } from './transition.js';

const PLUGIN_ID = 'genara/sqlite';
const PRISMA = 'genara/prisma';

/** Whether genara/prisma deploys this SQL with `prisma migrate deploy`: installed, with its option migrations on. */
function readPrismaMigrations(ctx: Pick<PluginContext, 'specData' | 'plugins'>): boolean {
  const info = ctx.plugins.get(PRISMA);
  if (!info) return false;
  const reference = ((ctx.specData.plugins ?? []) as { id: string; configuration?: unknown }[]).find((entry) => entry.id === PRISMA || entry.id === info.artifactId);
  // A prisma without the option (before 4.18.0) leaves the deploy to migrate.sh.
  return mergeConfig(info.manifest, reference?.configuration as never).options.migrations === true;
}

export default definePlugin({
  // The migrations are appended, never rendered: a sync would otherwise rewrite one the project already ran.
  async transition(ctx) {
    // A database the plugin did not serve before has no migration yet: its tables count as new, else no CREATE TABLE is ever written.
    const served = new Set(ctx.before === null ? [] : listElements({ specData: ctx.before, plugins: ctx.plugins }, PLUGIN_ID, 'database'));
    const enumsNow = (ctx.specData as { enums?: Enums }).enums ?? {};
    for (const group of buildDatabaseFiles(ctx, PLUGIN_ID)) {
      const folder = migrationsDir(group.name, readPrismaMigrations(ctx));
      if (ctx.before === null || !group.databaseIds.some((id) => served.has(id))) {
        await ctx.workspace.write(`${folder}/0_init/migration.sql`, renderMigration(group.databaseIds, ctx.specData.tables ?? {}, enumsNow));
        continue;
      }
      const tablesBefore = Object.fromEntries(Object.entries(ctx.before.tables ?? {}).filter(([, table]) => served.has(table.databaseId)));
      const sql = renderTransition(group.databaseIds, tablesBefore, ctx.specData.tables ?? {}, (ctx.before as { enums?: Enums }).enums ?? {}, enumsNow);
      if (sql === '') continue;
      const path = `${folder}/${buildMigrationName(ctx.specData.updatedAt, sql)}/migration.sql`;
      await ctx.workspace.write(path, sql);
      for (const loss of readLosses(sql)) ctx.log('warn', `${path}: ${loss} Copy what you need above that statement before the migration runs.`);
    }
  },

  async apply(ctx) {
    const groups = buildDatabaseFiles(ctx, PLUGIN_ID);
    if (groups.length === 0) return;
    assertListColumnsServed(ctx.specData, ctx.plugins, groups.flatMap((group) => group.databaseIds));
    const enums = (ctx.specData as { enums?: Enums }).enums ?? {};
    const single = groups.length === 1;
    const viaPrisma = readPrismaMigrations(ctx);
    for (const group of groups) {
      const dir = groupDir(group.name);
      await ctx.workspace.write(`${dir}/schema.sql`, `${renderMigration(group.databaseIds, ctx.specData.tables ?? {}, enums)}\n`);
      await ctx.workspace.write(`${migrationsDir(group.name, viaPrisma)}/migration_lock.toml`, MIGRATION_LOCK);
      // With Prisma's migrations the image and the deploy are its; this plugin writes the SQL only.
      if (viaPrisma) continue;
      await ctx.workspace.write(`${dir}/migrate.sh`, buildMigrateScript(group.name, group.members, single));
      await ctx.workspace.write(`${dir}/Dockerfile.migrate`, buildMigrateDockerfile(group.name));
    }
    ctx.log('info', `${groups.length} SQLite file(s): ${groups.map((group) => `${group.name} (${group.members.join(', ')})`).join(', ')}`);
  },
});
