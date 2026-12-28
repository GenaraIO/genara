import type { PluginContext } from './context.js';
import type { DatabaseFile } from './apps.js';
import { databaseLayout, type PhysicalResource } from './databases.js';
import { listElements } from './elements.js';
import { rendersService } from './service-runtime.js';

const ALEMBIC = 'genara/alembic';
const GOOSE = 'genara/goose';
const PRISMA = 'genara/prisma';

type ScopeContext = Pick<PluginContext, 'specData' | 'plugins'>;

const isRelational = (database: PhysicalResource): boolean => (database.kind ?? (database.engine === 'mongodb' ? 'collection' : 'relational')) === 'relational';

/** The relational databases a migration plugin applies to, each with the services that use it through genara/prisma. */
function listChosen(ctx: ScopeContext, pluginId: string): { database: PhysicalResource; prismaServices: string[] }[] {
  const chosen = new Set(ctx.plugins.has(pluginId) ? listElements(ctx, pluginId, 'database') : []);
  return databaseLayout(ctx.specData)
    .filter((database) => chosen.has(database.id) && isRelational(database))
    .map((database) => ({ database, prismaServices: database.services.filter((member) => rendersService(ctx, PRISMA, member.serviceId)).map((member) => member.name) }));
}

/**
 * The databases a migration plugin other than Prisma (genara/alembic, genara/goose) migrates; genara/postgresql writes no SQL for them.
 * One a service uses through genara/prisma stays with Prisma, whose client needs its own schema.
 */
export const pickMigratedDatabases = (ctx: ScopeContext, pluginId: string): PhysicalResource[] =>
  listChosen(ctx, pluginId).flatMap(({ database, prismaServices }) => (prismaServices.length === 0 ? [database] : []));

/** A line per database a migration plugin applies to and leaves to Prisma, for its log. */
export const describePrismaDatabases = (ctx: ScopeContext, pluginId: string): string[] =>
  listChosen(ctx, pluginId).flatMap(({ database, prismaServices }) =>
    prismaServices.length === 0 ? [] : [`${database.name}: ${PRISMA} migrates it for ${prismaServices.join(', ')}, so ${pluginId} writes nothing for it; take the database out of ${pluginId}`],
  );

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
