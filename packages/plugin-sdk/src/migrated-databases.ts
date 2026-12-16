import type { PluginContext } from './context.js';
import type { DatabaseFile } from './apps.js';
import { databaseLayout, type PhysicalResource } from './databases.js';
import { rendersService } from './service-runtime.js';

const ALEMBIC = 'genara/alembic';
const GOOSE = 'genara/goose';
const PRISMA = 'genara/prisma';

type ScopeContext = Pick<PluginContext, 'specData' | 'plugins'>;

const isRelational = (database: PhysicalResource): boolean => (database.kind ?? (database.engine === 'mongodb' ? 'collection' : 'relational')) === 'relational';

/**
 * The relational databases a migration plugin other than Prisma (genara/alembic, genara/goose) migrates; genara/postgresql writes no SQL for them.
 * Unscoped, a database a service uses through genara/prisma stays with genara/postgresql. A `databaseIds` scope that names such a database fails the export.
 */
export function pickMigratedDatabases(ctx: ScopeContext, pluginId: string): PhysicalResource[] {
  if (!ctx.plugins.has(pluginId)) return [];
  const relational = databaseLayout(ctx.specData, pluginId).filter(isRelational);
  const listPrismaUsers = (database: PhysicalResource): string[] =>
    database.services.filter((member) => rendersService(ctx, PRISMA, member.serviceId)).map((member) => member.name);
  const scoped = (ctx.specData.plugins?.find((entry) => entry.id === pluginId)?.databaseIds?.length ?? 0) > 0;
  if (!scoped) return relational.filter((database) => listPrismaUsers(database).length === 0);
  for (const database of relational) {
    const users = listPrismaUsers(database);
    if (users.length > 0) {
      throw new Error(
        `io.${pluginId.replace('/', '.')} is scoped to the database ${database.name}, but io.genara.prisma serves it to ${users.join(', ')} and needs its Prisma schema. Take ${database.name} out of the scope, or render those services without Prisma.`,
      );
    }
  }
  return relational;
}

/** The files of a database plugin without the databases genara/alembic or genara/goose migrate: each of those stays a database of its own. */
export function pruneMigratedDatabases(ctx: ScopeContext, files: DatabaseFile[]): DatabaseFile[] {
  const migrated = new Set([ALEMBIC, GOOSE].flatMap((pluginId) => pickMigratedDatabases(ctx, pluginId)).map((database) => database.id));
  if (migrated.size === 0) return files;
  const names = new Map(Object.entries(ctx.specData.databases ?? {}).map(([id, database]) => [id, database.name]));
  return files.flatMap((file) => {
    const databaseIds = file.databaseIds.filter((id) => !migrated.has(id));
    if (databaseIds.length === file.databaseIds.length) return [file];
    if (databaseIds.length === 0) return [];
    const kept = new Set(databaseIds.map((id) => names.get(id)));
    return [{ ...file, databaseIds, members: file.members.filter((name) => kept.has(name)) }];
  });
}
