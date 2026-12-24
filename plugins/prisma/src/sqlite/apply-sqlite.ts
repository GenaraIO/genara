import { HELPERS, applyModuleRegistration, mergeImports, readImports, withImports, type DatabaseFile, type PluginContext } from '@genara-io/plugin-sdk';
import { inUnit, type Unit } from '../units';
import type { Enums } from './enums';
import { buildModelName } from './plan';
import { renderSchema } from './schema';

const pascal = (name: string): string =>
  name
    .split('-')
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');
const envKey = (file: string): string => `${file.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;
const defaultUrl = (file: string): string => `file:./data/${file}.db`;
const className = (file: string): string => `${pascal(file)}PrismaService`;
// The name of the client a service holds: "library" → libraryPrisma.
const fieldName = (file: string): string => `${HELPERS.camel(file)}Prisma`;

// Versions match genara/monolith-sqlite; adapter-libsql 7.10.1 is the line's latest (npm, 2026-11-15).
const PACKAGE_PATCH = {
  dependencies: {
    '@prisma/adapter-libsql': '^7.8.0',
    '@prisma/client': '^7.8.0',
    prisma: '^7.8.0',
  },
};

// Client only: the migrations are the SQL of genara/sqlite in databases/<file>/; the config names one schema for `prisma generate`.
const prismaConfig = (schemaPath: string): string => `import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "${schemaPath}",
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
`;

// In the app, where node_modules resolve prisma/config; the config in databases/<file>/ only works in its migrate image.
const migrateConfig = (file: string, up: string): string => `import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "${up}databases/${file}/prisma/schema.prisma",
  migrations: {
    path: "${up}databases/${file}/prisma/migrations",
  },
  datasource: {
    url: process.env["${envKey(file)}"],
  },
});
`;
const migrateConfigPath = (file: string): string => `prisma.${file}.migrate.config.ts`;

// With one file in the project the plain DATABASE_URL is read too; with several it would be ambiguous.
// SQLite makes the file but not its folder, so the folder is made first (the migration script does the same).
const clientService = (file: string, single: boolean): string => `import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PrismaClient } from '../prisma/${file}/generated/prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

// Read when Nest builds the service, not at import: the app may set the variable after this module loads.
const readUrl = (): string => process.env.${envKey(file)} ?? ${single ? 'process.env.DATABASE_URL ?? ' : ''}'${defaultUrl(file)}';

@Injectable()
export class ${className(file)} extends PrismaClient {
  constructor() {
    const url = readUrl();
    if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
    super({ adapter: new PrismaLibSql({ url }) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
`;

// Without NestJS the client is a plain module the service imports; the folder is made when it loads.
const clientModule = (file: string, single: boolean): string => `import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PrismaClient } from '../prisma/${file}/generated/prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

const url = process.env.${envKey(file)} ?? ${single ? 'process.env.DATABASE_URL ?? ' : ''}'${defaultUrl(file)}';
if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });

export const ${fieldName(file)} = new PrismaClient({ adapter: new PrismaLibSql({ url }) });
`;

// Global, so a module of any service of the app reaches the clients without importing this module itself.
const persistenceModule = (files: string[]): string => `import { Global, Module } from '@nestjs/common';
${files.map((file) => `import { ${className(file)} } from './${file}.prisma.service';\n`).join('')}
@Global()
@Module({
  providers: [${files.map(className).join(', ')}],
  exports: [${files.map(className).join(', ')}],
})
export class PersistenceModule {}
`;

// The property of the client for a table: Prisma lowers the first letter of the model's name.
const clientModel = (table: string): string => {
  const model = buildModelName(table);
  return `${model[0]!.toLowerCase()}${model.slice(1)}`;
};

const README_TITLE = '## Database';

/** A service whose constructor takes nothing but clients: its class, its file under src/ and the clients. */
type TestedService = { type: string; path: string; clients: string[] };

// The name of the first exported class.
const EXPORTED_CLASS = /export class (\w+)/;

/** A test of one service as the project needs it: no server, no mock, the migrated file behind the clients. */
function buildTestExample({ type, path, clients }: TestedService): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const up = path.includes('/') ? '..' : '.';
  return `A test needs no server. \`bun run test\` migrates the file before it, so leave the address alone in the test:

\`\`\`ts
// src/${path}.service.test.ts
import { beforeAll, describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
${clients.map((name) => `import { ${className(name)} } from '${up}/${name}.prisma.service';`).join('\n')}
import { ${type} } from './${file}.service';

const service = new ${type}(${clients.map((name) => `new ${className(name)}()`).join(', ')});

it('refuses a second one', async () => {
  await expect(service.<method>(<input>)).rejects.toThrow(ConflictException);
});
\`\`\`

\`DATABASE_URL=file:$(mktemp -d)/test.db bun run test\` runs them on a new file, without the rows of the last run.
`;
}

/** The README with a section on the clients of the app, before its list of endpoints. */
function addDatabaseNote(readme: string, files: DatabaseFile[], tables: NonNullable<PluginContext['specData']['tables']>, single: boolean, tested: TestedService | undefined): string {
  const lines = files.map((file) => {
    const models = Object.values(tables)
      .filter((table) => file.databaseIds.includes(table.databaseId))
      .map((table) => `\`this.${fieldName(file.name)}.${clientModel(table.name)}\``)
      .sort();
    return `- ${file.name}, address in \`${envKey(file.name)}\`${single ? ' or `DATABASE_URL`' : ''}: ${models.join(', ')}`;
  });
  const table = Object.values(tables).find((each) => files[0]!.databaseIds.includes(each.databaseId));
  const client = table ? `this.${fieldName(files[0]!.name)}.${clientModel(table.name)}` : undefined;
  const calls = client
    ? `
The calls are those of Prisma: \`await ${client}.findUnique({ where: { id } })\`, \`.findMany({ where })\`, \`.create({ data })\`,
\`.update({ where: { id }, data })\`, \`.delete({ where: { id } })\`, \`.count({ where })\`. A time comes back as a \`Date\`.
`
    : '';
  const section = `${README_TITLE}

The service holds a Prisma client per database file, one model per table. Fields are named like the columns.

${lines.join('\n')}
${calls}
\`bun run start:prod\` and \`bun run test\` migrate the file first; \`bun run db:migrate\` does it alone. Change tables in the
Genara model and pull: that writes the next migration. Leave \`databases/\` as it is. A relative path in the address counts
from this folder.
${tested ? `\n${buildTestExample(tested)}` : ''}`;
  const at = readme.indexOf('## Endpoints');
  return at === -1 ? `${readme.trimEnd()}\n\n${section}` : `${readme.slice(0, at)}${section}\n${readme.slice(at)}`;
}

/** The constructor of a service class takes the clients as parameters, after the ones it has; a class without a constructor gets one. */
export function injectClients(source: string, clients: { field: string; type: string; from: string }[]): string {
  const fresh = clients.filter((client) => !source.includes(`${client.field}: ${client.type}`));
  if (fresh.length === 0) return source;
  const parameters = fresh.map((client) => `private readonly ${client.field}: ${client.type}`);
  let next = source;
  const start = source.indexOf('constructor(');
  if (start >= 0) {
    // The parameter list ends at the bracket that closes the one the constructor opened; the parameters hold brackets themselves.
    let depth = 0;
    let end = -1;
    for (let at = start + 'constructor'.length; at < source.length; at += 1) {
      if (source[at] === '(') depth += 1;
      if (source[at] === ')') depth -= 1;
      if (depth === 0) {
        end = at;
        break;
      }
    }
    const own = source.slice(start + 'constructor('.length, end).trim().replace(/,\s*$/, '');
    const list = own === '' ? parameters.join(', ') : `\n    ${own},\n${parameters.map((parameter) => `    ${parameter},`).join('\n')}\n  `;
    next = `${source.slice(0, start)}constructor(${list}${source.slice(end)}`;
  } else {
    next = source.replace(/(export class \w+ \{\n)/, `$1  constructor(${parameters.join(', ')}) {}\n\n`);
  }
  return withImports(next, mergeImports(readImports(next), fresh.map((client) => `import { ${client.type} } from '${client.from}';`)));
}

/**
 * The SQLite files an app reaches: for each a Prisma schema and a client service, one global module that provides them all, the clients
 * in the constructor of the services whose workflows reach the file, and the scripts to generate the client and migrate the files.
 */
export async function applySqlite(ctx: PluginContext, unit: Unit, files: DatabaseFile[], total: number, nest: boolean, viaPrisma: boolean): Promise<void> {
  const at = (path: string) => inUnit(unit, path);
  const names = files.map((file) => file.name);
  const enums = (ctx.specData as { enums?: Enums }).enums ?? {};
  for (const file of files) {
    await ctx.workspace.write(at(`prisma/${file.name}/schema.prisma`), renderSchema(file.databaseIds, ctx.specData.tables ?? {}, ctx.specData.databases ?? {}, enums));
    await ctx.workspace.write(at(nest ? `src/${file.name}.prisma.service.ts` : `src/${file.name}.prisma.ts`), nest ? clientService(file.name, total === 1) : clientModule(file.name, total === 1));
  }
  await ctx.workspace.write(at('prisma.config.ts'), prismaConfig(`prisma/${names[0]}/schema.prisma`));
  if (nest) await ctx.workspace.write(at('src/persistence.module.ts'), persistenceModule(names));

  const modulePath = at('src/app.module.ts');
  const moduleSource = nest ? await ctx.workspace.read(modulePath) : null;
  if (moduleSource !== null) {
    const result = applyModuleRegistration({ path: modulePath, source: moduleSource }, 'imports', [{ symbol: 'PersistenceModule', from: './persistence.module' }]);
    if (result.source !== moduleSource) await ctx.workspace.write(modulePath, result.source);
  }

  // A service of a group has its own folder in the app; an app of one service keeps it in src.
  let tested: TestedService | undefined;
  for (const serviceId of nest ? unit.serviceIds : []) {
    const service = ctx.specData.services[serviceId];
    if (!service) continue;
    const reached = files.filter((file) => file.services.some((member) => member.serviceId === serviceId));
    if (reached.length === 0) continue;
    const folder = HELPERS.kebab(service.name);
    const servicePath = unit.grouped ? at(`src/${folder}/${folder}.service.ts`) : at(`src/${folder}.service.ts`);
    const source = await ctx.workspace.read(servicePath);
    if (source === null) continue;
    const base = unit.grouped ? '..' : '.';
    const injected = injectClients(source, reached.map((file) => ({ field: fieldName(file.name), type: className(file.name), from: `${base}/${file.name}.prisma.service` })));
    if (injected !== source) await ctx.workspace.write(servicePath, injected);
    const type = EXPORTED_CLASS.exec(source)?.[1];
    // Other parameters of the constructor would need values of their own in the example.
    if (type && !source.replace(/constructor\(\s*\)/, '').includes('constructor(')) tested ??= { type, path: unit.grouped ? `${folder}/${folder}` : folder, clients: reached.map((file) => file.name) };
  }

  // Up to the project root, where databases/<file>/ lives.
  const up = `${unit.dir.split('/').map(() => '..').join('/')}/`;
  for (const name of viaPrisma ? names : []) await ctx.workspace.write(at(migrateConfigPath(name)), migrateConfig(name, up));
  await ctx.workspace.mergeJson(at('package.json'), {
    ...PACKAGE_PATCH,
    scripts: {
      'prisma:generate': names.map((name) => `prisma generate --schema prisma/${name}/schema.prisma`).join(' && '),
      // A fresh checkout has no generated client, and the build and the tests import it.
      prebuild: 'bun run prisma:generate',
      pretest: viaPrisma ? 'bun run prisma:generate && bun run db:migrate' : 'bun run prisma:generate',
      // The file lives next to its one app, so the start brings it up to date; the container starts dist/ without this script.
      ...(viaPrisma ? { 'prestart:prod': 'bun run db:migrate' } : {}),
      // With the option migrations Prisma replaces the sqlite3 script with prisma migrate deploy over the SQL in databases/<file>/prisma.
      // The address is read as the client reads it: the plain DATABASE_URL counts when the project has one file.
      'db:migrate': names
        .map((name) =>
          viaPrisma
            ? `mkdir -p data && ${envKey(name)}="\${${envKey(name)}:-${total === 1 ? `\${DATABASE_URL:-${defaultUrl(name)}}` : defaultUrl(name)}}" prisma migrate deploy --config ${migrateConfigPath(name)}`
            : `sh ${up}databases/${name}/migrate.sh`,
        )
        .join(' && '),
    },
  });

  // The part of the README that genara/nestjs writes for the logic: how the service reaches its tables.
  const readmePath = at('README.md');
  const readme = nest && viaPrisma ? await ctx.workspace.read(readmePath) : null;
  if (readme !== null && !readme.includes(README_TITLE)) await ctx.workspace.write(readmePath, addDatabaseNote(readme, files, ctx.specData.tables ?? {}, total === 1, tested));

  const envPath = at('.env-example');
  const env = await ctx.workspace.read(envPath);
  if (env !== null) {
    const missing = names.filter((name) => !env.includes(`${envKey(name)}=`));
    if (missing.length > 0) await ctx.workspace.write(envPath, `${env === '' || env.endsWith('\n') ? env : `${env}\n`}${missing.map((name) => `${envKey(name)}=${defaultUrl(name)}\n`).join('')}`);
  }
}
