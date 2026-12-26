import { applyModuleRegistration, type AppUnit, buildAppUnits, buildDatabaseFiles, type DatabaseFile, definePlugin, HELPERS, inScope, inUnit, type PluginContext, referenceOf, rendersService } from '@genara-io/plugin-sdk';
import { listServiceFiles } from './service-files';
import { applySqlite, describeClient, injectClients, injectReached } from './sqlite/apply-sqlite';
import { applyErrorFilter } from './error-filter';
import { applyStandardMethods, sortIds } from './standard/apply-standard';
import { addIgnored } from './gitignore';
import { applyMigrations } from './migrations/apply-migrations';
import type { Enums } from './postgres/enums';
import { renderSchema } from './postgres/schema';

const POSTGRESQL = 'genara/postgresql';
const SQLITE = 'genara/sqlite';

// The client wrapper every service gets: a pg pool behind the Prisma adapter.
const PRISMA_SERVICE = `import { Injectable } from '@nestjs/common';
import { PrismaClient } from '../prisma/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

@Injectable()
export class PrismaService extends PrismaClient {
  constructor() {
    super({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
`;

// Without NestJS the client is a plain module: no decorator, no lifecycle hook, nothing to register; the service imports it.
const PRISMA_CLIENT = `import { PrismaClient } from '../prisma/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

export const prisma = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) });
`;

// Client only: the migrations live in databases/<name>/, so the service config names no migrations path.
const PRISMA_CONFIG = `import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
`;

// Versions match the template's package.json.genara; one source once the template retires.
const PACKAGE_PATCH = {
  dependencies: {
    '@prisma/adapter-pg': '^7.8.0',
    '@prisma/client': '^7.8.0',
    pg: '^8.23.0',
    prisma: '^7.8.0',
  },
  devDependencies: {
    '@types/pg': '^8.21.0',
  },
  scripts: {
    'prisma:generate': 'prisma generate',
  },
};

// "order-db" → "OrderDb" for the class, "ORDER_DB" for the env key: the same key helm-chart and compose-backend set.
const pascal = (database: string): string =>
  database
    .split('-')
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');
const envKey = (database: string): string => `${database.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

const clientService = (database: string): string => `import { Injectable } from '@nestjs/common';
import { PrismaClient } from '../prisma/${database}/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

@Injectable()
export class ${pascal(database)}PrismaService extends PrismaClient {
  constructor() {
    super({ adapter: new PrismaPg(new Pool({ connectionString: process.env.${envKey(database)} })) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
`;

// The same for a service with several databases: "order-db" → orderDbPrisma.
const clientModule = (database: string): string => `import { PrismaClient } from '../prisma/${database}/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

export const ${HELPERS.camel(database)}Prisma = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.${envKey(database)} })) });
`;

const readEnums = (ctx: PluginContext): Enums => (ctx.specData as { enums?: Enums }).enums ?? {};

/** An app that reaches several PostgreSQL databases, or a group: one schema, one client and one service class per database. */
async function applySeveral(ctx: PluginContext, unit: AppUnit, groups: DatabaseFile[], nest: boolean): Promise<void> {
  const at = (path: string): string => inUnit(unit, path);
  const names = groups.map((group) => group.name);
  for (const group of groups) {
    const schema = renderSchema(group.databaseIds, ctx.specData.tables ?? {}, ctx.specData.databases ?? {}, readEnums(ctx));
    await ctx.workspace.write(at(`prisma/${group.name}/schema.prisma`), nest ? sortIds(schema) : schema);
    await ctx.workspace.write(at(nest ? `src/${group.name}.prisma.service.ts` : `src/${group.name}.prisma.ts`), nest ? clientService(group.name) : clientModule(group.name));
  }
  // prisma.config needs one schema; generate names each with --schema.
  await ctx.workspace.write(at('prisma.config.ts'), PRISMA_CONFIG.replace('prisma/schema.prisma', `prisma/${names[0]}/schema.prisma`));

  const modulePath = at('src/app.module.ts');
  const moduleSource = nest ? await ctx.workspace.read(modulePath) : null;
  if (moduleSource !== null) {
    const result = applyModuleRegistration(
      { path: modulePath, source: moduleSource },
      'providers',
      names.map((name) => ({ symbol: `${pascal(name)}PrismaService`, from: `./${name}.prisma.service` })),
    );
    await ctx.workspace.write(modulePath, result.source);
  }

  await ctx.workspace.mergeJson(at('package.json'), {
    ...PACKAGE_PATCH,
    scripts: { 'prisma:generate': names.map((name) => `prisma generate --schema prisma/${name}/schema.prisma`).join(' && ') },
  });

  await addEnvKeys(ctx, unit, names.map(envKey));
  if (!nest) return;
  await injectReached(ctx, unit, groups);
  await applyStandardMethods(ctx, unit, groups.map((file) => ({ file, client: describeClient(file.name) })));
}

/** The keys of the database addresses, below what the framework wrote into .env-example. */
async function addEnvKeys(ctx: PluginContext, unit: AppUnit, keys: string[]): Promise<void> {
  const path = inUnit(unit, '.env-example');
  const env = await ctx.workspace.read(path);
  if (env === null) return;
  const present = new Set(env.split('\n').map((line) => line.split('=')[0]));
  const missing = keys.filter((key) => !present.has(key));
  if (missing.length > 0) await ctx.workspace.write(path, `${env === '' || env.endsWith('\n') ? env : `${env}\n`}${missing.map((key) => `\n${key}=\n`).join('')}`);
}

async function applyService(ctx: PluginContext, unit: AppUnit, groups: DatabaseFile[], nest: boolean): Promise<void> {
  {
    const serviceId = unit.serviceIds[0]!;
    const service = ctx.specData.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);

    const rendered: Record<string, string> = nest ? { 'src/prisma.service.ts': PRISMA_SERVICE } : { 'src/prisma.ts': PRISMA_CLIENT };

    // The NestJS plugin writes the project files of its services; without it the package.json is made here by the merge below.
    const name = !nest || (await ctx.workspace.exists(`services/${service.name}/package.json`)) ? service.name : null;
    if (!name) throw new Error(`genara/nestjs left no services/${service.name}/package.json`);

    // The client sees the whole PostgreSQL database the service's connections reach; several databases, one client each.
    if (groups.length > 1) {
      await applySeveral(ctx, { ...unit, dir: `services/${name}` }, groups, nest);
      return;
    }
    const schema = renderSchema(groups[0]!.databaseIds, ctx.specData.tables ?? {}, ctx.specData.databases ?? {}, readEnums(ctx));
    rendered['prisma/schema.prisma'] = nest ? sortIds(schema) : schema;
    rendered['prisma.config.ts'] = PRISMA_CONFIG;

    for (const [path, content] of Object.entries(rendered)) {
      await ctx.workspace.write(`services/${name}/${path}`, content);
    }

    const modulePath = `services/${name}/src/app.module.ts`;
    const moduleSource = nest ? await ctx.workspace.read(modulePath) : null;
    if (moduleSource !== null) {
      const result = applyModuleRegistration({ path: modulePath, source: moduleSource }, 'providers', [
        { symbol: 'PrismaService', from: './prisma.service' },
      ]);
      if (result.source !== moduleSource) await ctx.workspace.write(modulePath, result.source);
    }

    if (nest) {
      for (const path of await listServiceFiles(ctx, unit, name)) {
        const source = (await ctx.workspace.read(path)) ?? '';
        await ctx.workspace.write(path, injectClients(source, [{ field: 'prisma', type: 'PrismaService', from: '../prisma.service' }]));
      }
      await applyStandardMethods(ctx, unit, [{ file: groups[0]!, client: { field: 'prisma', models: '../prisma/generated/prisma/models' } }]);
      await addEnvKeys(ctx, unit, ['DATABASE_URL']);
    }

    // genara/nestjs-service rewrites package.json unconditionally every run, so this merge must
    // run every time too or the dependency/script keys added here disappear again.
    await ctx.workspace.mergeJson(`services/${name}/package.json`, PACKAGE_PATCH);
  }
}

/** Whether Prisma deploys the migrations: the option `migrations`, on unless switched off. */
const readMigrationsEnabled = (ctx: PluginContext): boolean => ctx.config.options.migrations !== false;

/** The client is TypeScript: a service a Python, Java or Go plugin renders reaches its database another way. */
const isOtherLanguage = (ctx: PluginContext, unit: AppUnit): boolean =>
  ctx.plugins.all().some((info) => {
    const language = info.manifest.contributes.runtime?.language;
    return language !== undefined && language !== 'typescript' && rendersService(ctx, info.id, unit.serviceIds[0]);
  });

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/prisma');
    // The client is a NestJS provider with a lifecycle in an app of genara/nestjs, and a plain module in any other TypeScript service.
    const hasNest = ctx.plugins.has('genara/nestjs');
    // With genara/sqlite in the stack the databases are SQLite files, whatever the app looks like; its clients are written here.
    const files = ctx.plugins.has(SQLITE) ? buildDatabaseFiles(ctx, SQLITE) : [];
    // The PostgreSQL databases of genara/postgresql: a group of spec databases shares one.
    const groups = ctx.plugins.has(POSTGRESQL) ? buildDatabaseFiles(ctx, POSTGRESQL) : [];
    const units = buildAppUnits(ctx);
    const nestScope = referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    for (const unit of units) {
      if (!inScope(unit, own?.serviceIds)) continue;
      const nest = hasNest && inScope(unit, nestScope);
      if (!nest && isOtherLanguage(ctx, unit)) continue;
      if (ctx.plugins.has(SQLITE)) {
        const reached = files.filter((file) => file.services.some((member) => unit.serviceIds.includes(member.serviceId)));
        if (reached.length === 0) continue;
        await applySqlite(ctx, unit, reached, files.length, nest, readMigrationsEnabled(ctx));
        await addIgnored(ctx, unit, true);
        if (nest) await applyErrorFilter(ctx, unit);
        continue;
      }
      // The whole project as one app holds every database, reached by an arrow or not.
      const whole = unit.grouped && units.length === 1;
      const reached = whole ? groups : groups.filter((group) => group.services.some((member) => unit.serviceIds.includes(member.serviceId)));
      // A service that reaches no database needs no client.
      if (reached.length === 0) continue;
      if (unit.grouped) {
        await applySeveral(ctx, unit, reached, nest);
        await addIgnored(ctx, unit, false);
        if (nest) await applyErrorFilter(ctx, unit);
        continue;
      }
      await applyService(ctx, unit, reached, nest);
      await addIgnored(ctx, unit, false);
      if (nest) await applyErrorFilter(ctx, unit);
    }
    if (readMigrationsEnabled(ctx)) await applyMigrations(ctx, groups, files);
  },
});
