import { applyModuleRegistration, type AppUnit, buildAppUnits, buildDatabaseFiles, databaseLayout, definePlugin, inScope, inUnit, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';
import type { Collection } from '@genara-io/model';
import type { Enums } from './enums.js';
import { moduleFile, pascal, schemaFile, type ModelNames } from './schema.js';

// Versions checked against npm on 2026-11-13: @nestjs/mongoose 12 supports Nest 12 and mongoose 7-9.
const PACKAGE_PATCH = { dependencies: { '@nestjs/mongoose': '^12.0.1', mongoose: '^9.12.1' } };

const MONGODB = 'genara/mongodb';

// One MongoDB database: MONGODB_URI; several: one key each, named after the database, as compose sets them.
const envKey = (database: string, several: boolean): string =>
  several ? `${database.toUpperCase().replace(/-/g, '_')}_MONGODB_URI` : 'MONGODB_URI';

/** One MongoDB database of genara/mongodb (a group of spec databases, or one alone) and the spec databases of it this app gets models for. */
type Connection = { name: string; databaseIds: string[] };

async function writeDatabase(ctx: PluginContext, unit: AppUnit, database: Connection, several: boolean): Promise<void> {
  const members = new Set(database.databaseIds);
  const collections = Object.entries(ctx.specData.collections ?? {})
    .filter(([, collection]) => members.has(collection.databaseId))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const models: ModelNames = new Map(collections.map(([id, collection]) => [id, pascal(collection.name)]));
  const dir = inUnit(unit, `src/${database.name}`);
  for (const [, collection] of collections) {
    await ctx.workspace.write(`${dir}/${collection.name}.schema.ts`, schemaFile(collection as Collection, models, (ctx.specData as { enums?: Enums }).enums));
  }
  const list = collections.map(([, collection]) => collection as Collection);
  await ctx.workspace.write(`${dir}/${database.name}.mongo.module.ts`, moduleFile(database.name, list, envKey(database.name, several), several ? database.name : null));
}

async function registerModules(ctx: PluginContext, unit: AppUnit, databases: string[]): Promise<void> {
  const modulePath = inUnit(unit, 'src/app.module.ts');
  const source = await ctx.workspace.read(modulePath);
  if (source === null) return;
  const result = applyModuleRegistration(
    { path: modulePath, source },
    'imports',
    databases.map((database) => ({ symbol: `${pascal(database)}MongoModule`, from: `./${database}/${database}.mongo.module` })),
  );
  if (result.source !== source) await ctx.workspace.write(modulePath, result.source);
}

// Below what genara/nestjs wrote into it.
async function addEnvKeys(ctx: PluginContext, unit: AppUnit, keys: string[]): Promise<void> {
  const envPath = inUnit(unit, '.env-example');
  const env = await ctx.workspace.read(envPath);
  if (env === null) return;
  const missing = keys.filter((key) => !env.includes(`${key}=`));
  if (missing.length > 0) await ctx.workspace.write(envPath, `${env === '' || env.endsWith('\n') ? env : `${env}\n`}${missing.map((key) => `${key}=\n`).join('')}`);
}

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/mongoose');
    // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
    const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    // Only the databases this installation was chosen for; without a choice it serves every collection database.
    const layout = databaseLayout(ctx.specData, 'genara/mongoose').filter((database) => (database.kind ?? (database.engine === 'mongodb' ? 'collection' : 'relational')) === 'collection');
    const scoped = new Set(layout.map((database) => database.id));
    // A group of genara/mongodb is one MongoDB database, so one connection.
    const groups = buildDatabaseFiles(ctx, MONGODB, 'collection');
    const units = buildAppUnits(ctx);
    for (const unit of units) {
      if (!inScope(unit, scope)) continue;
      if (!(await ctx.workspace.exists(inUnit(unit, 'package.json')))) throw new Error(`genara/nestjs left no ${inUnit(unit, 'package.json')}`);

      // An app reaches every database one of its services reaches; the whole project as one app holds every one.
      const whole = unit.grouped && units.length === 1;
      const reached = new Set(layout.filter((database) => whole || database.services.some((member) => unit.serviceIds.includes(member.serviceId))).map((database) => database.id));
      const databases: Connection[] = groups
        .map((group) => ({ name: group.name, databaseIds: group.databaseIds.filter((id) => scoped.has(id) && reached.has(id)) }))
        .filter((group) => group.databaseIds.length > 0);
      if (databases.length === 0) continue;

      const several = databases.length > 1;
      for (const database of databases) await writeDatabase(ctx, unit, database, several);
      await registerModules(ctx, unit, databases.map((database) => database.name));
      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), PACKAGE_PATCH);
      await addEnvKeys(ctx, unit, databases.map((database) => envKey(database.name, several)));
    }
  },
});
