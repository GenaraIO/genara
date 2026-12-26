import { applyModuleRegistration, type AppUnit, type DatabaseFile, HELPERS, inUnit, mergeImports, type PluginContext, readImports, withImports } from '@genara-io/plugin-sdk';
import { buildWayUp, listServiceFiles } from '../service-files';
import { applyStandardMethods, sortIds } from '../standard/apply-standard';
import type { Enums } from './enums';
import { buildModelName, planGroup, type Link } from './plan';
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
// It finds the file as the client does, so a call of the Prisma CLI needs no other address than the server.
const migrateConfig = (file: string, up: string, single: boolean): string => `import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "${up}databases/${file}/prisma/schema.prisma",
  migrations: {
    path: "${up}databases/${file}/prisma/migrations",
  },
  datasource: {
    url: process.env["${envKey(file)}"] || ${single ? 'process.env["DATABASE_URL"] || ' : ''}"${defaultUrl(file)}",
  },
});
`;
const migrateConfigPath = (file: string): string => `prisma.${file}.migrate.config.ts`;

// With one file in the project the plain DATABASE_URL is read too; with several it would be ambiguous.
// SQLite makes the file but not its folder, so the folder is made first (the migration script does the same).
const clientService = (file: string, single: boolean): string => `import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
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
    const url = readUrl();
    if (!url.startsWith('file:')) return;
    // SQLite opens a file nobody migrated as an empty one; without this line the first query is the first to say so.
    const [tables] = await this.$queryRaw<{ count: bigint }[]>\`SELECT count(*) AS count FROM sqlite_master WHERE type = 'table'\`;
    if (Number(tables?.count) === 0) new Logger(${className(file)}.name).error(\`\${url} has no tables, so every query fails: run "bun run db:migrate" first\`);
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

const isOptional = (link: Link): boolean => link.columns.some((name) => link.ownerTable.columns.find((column) => column.name === name)?.nullable);

// More tables or references than this are told by their rule instead of one by one: a long README is not read.
const LISTED = 12;

/** What a delete does to the rows that refer to the deleted one: a line per effect with the columns that have it. */
function describeDeletes(links: Link[]): string {
  if (links.length > LISTED) {
    return `The delete of a row others refer to answers 409. \`on-delete=\` at the column in the model changes it: \`cascade\` deletes those
rows too, \`set-null\` empties the column, which an optional one does without it.
`;
  }
  const list = (wanted: string[]): string =>
    links
      // Without an action a required reference refuses the delete and an optional one is cleared, as genara/sqlite writes it.
      .filter((link) => wanted.includes(link.foreignKey.onDelete ?? (isOptional(link) ? 'SetNull' : 'Restrict')))
      .map((link) => `\`${link.ownerTable.name}.${link.columns.join(', ')}\``)
      .sort()
      .join(', ');
  const [refused, deleted, cleared] = [list(['Restrict', 'NoAction']), list(['Cascade']), list(['SetNull'])];
  const effects = [
    ...(refused ? [`- answers 409 while a row refers to it by ${refused}`] : []),
    ...(deleted ? [`- deletes the rows that refer to it by ${deleted}`] : []),
    ...(cleared ? [`- empties ${cleared}`] : []),
  ];
  return `The delete of a row others refer to (\`on-delete=cascade\`, \`set-null\` or \`restrict\` at the column in the model changes it):

${effects.join('\n')}
`;
}

/** The README with a section on the clients of the app, before its list of endpoints. */
function addDatabaseNote(readme: string, files: DatabaseFile[], tables: NonNullable<PluginContext['specData']['tables']>, single: boolean): string {
  const lines = files.map((file) => {
    const models = Object.values(tables)
      .filter((table) => file.databaseIds.includes(table.databaseId))
      .map((table) => `\`${clientModel(table.name)}\``)
      .sort();
    return `- ${file.name}: the class \`${className(file.name)}\` in \`src/${file.name}.prisma.service.ts\`, address in \`${envKey(file.name)}\`${single ? ' or `DATABASE_URL`' : ''}. In a service \`this.${fieldName(file.name)}.<model>\`, with the models ${models.length > LISTED ? `named like the tables in camelCase, such as ${models.slice(0, 3).join(', ')}` : models.join(', ')}`;
  });
  const links = files.flatMap((file) => planGroup(file.databaseIds, tables).links);
  const section = `${README_TITLE}

The service holds a Prisma client per database file, one model per table with the usual methods (\`findMany\`,
\`findUnique\`, \`create\`, \`update\`, \`delete\`, \`count\`) and types. Fields are named like the columns, relations like the
table they lead to: \`include: { <table>: true }\`, a second one to the same table \`<table>_by_<column>\`. Each client is
a class of this project that reads its address when it is created; the package \`@prisma/client\` holds no client here.
A query that breaks a \`unique\` column or a reference answers 409, an update or delete of a missing row 404;
the log of the server then names the query and the reason.

${lines.join('\n')}
${links.length === 0 ? '' : `\n${describeDeletes(links)}`}
\`bun run start:prod\` and \`bun run test\` migrate the file first, \`node dist/src/main\` and \`bun test\` do not;
\`bun run db:migrate\` does it alone. Change tables in the Genara model and pull: that writes the next migration. Leave \`databases/\` as it is. A relative path in the address counts
from this folder.
`;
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

/** Gives the service classes of an app the clients of the databases their service reaches. */
export async function injectReached(ctx: PluginContext, unit: AppUnit, files: DatabaseFile[]): Promise<void> {
  for (const serviceId of unit.serviceIds) {
    const service = ctx.specData.services[serviceId];
    const reached = files.filter((file) => file.services.some((member) => member.serviceId === serviceId));
    if (!service || reached.length === 0) continue;
    for (const path of await listServiceFiles(ctx, unit, service.name)) {
      const source = (await ctx.workspace.read(path)) ?? '';
      const injected = injectClients(source, reached.map((file) => ({ field: fieldName(file.name), type: className(file.name), from: `${buildWayUp(unit, path)}/${file.name}.prisma.service` })));
      if (injected !== source) await ctx.workspace.write(path, injected);
    }
  }
}

/** The client of a database file as the service classes hold it. */
export const describeClient = (file: string): { field: string; models: string } => ({ field: fieldName(file), models: `../prisma/${file}/generated/prisma/models` });

/**
 * The SQLite files an app reaches: for each a Prisma schema and a client service, one global module that provides them all, the clients
 * in the constructor of the services whose connections reach the file, and the scripts to generate the client and migrate the files.
 */
export async function applySqlite(ctx: PluginContext, unit: AppUnit, files: DatabaseFile[], total: number, nest: boolean, viaPrisma: boolean): Promise<void> {
  const at = (path: string) => inUnit(unit, path);
  const names = files.map((file) => file.name);
  const enums = (ctx.specData as { enums?: Enums }).enums ?? {};
  for (const file of files) {
    const schema = renderSchema(file.databaseIds, ctx.specData.tables ?? {}, ctx.specData.databases ?? {}, enums);
    await ctx.workspace.write(at(`prisma/${file.name}/schema.prisma`), nest ? sortIds(schema) : schema);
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

  if (nest) await injectReached(ctx, unit, files);

  // Up to the project root, where databases/<file>/ lives.
  const up = `${unit.dir.split('/').map(() => '..').join('/')}/`;
  for (const name of viaPrisma ? names : []) await ctx.workspace.write(at(migrateConfigPath(name)), migrateConfig(name, up, total === 1));
  await ctx.workspace.mergeJson(at('package.json'), {
    ...PACKAGE_PATCH,
    scripts: {
      'prisma:generate': names.map((name) => `prisma generate --schema prisma/${name}/schema.prisma`).join(' && '),
      // A fresh checkout has no generated client, and the build and the tests import it.
      prebuild: 'bun run prisma:generate',
      pretest: viaPrisma ? 'bun run prisma:generate && bun run db:migrate' : 'bun run prisma:generate',
      // The file lives next to its one app, so the start brings it up to date; the container starts dist/ without this script.
      // One script, no prestart:prod: an agent took that one for the start (benchmark). exec hands a kill on to the server.
      ...(viaPrisma && nest ? { 'start:prod': 'bun run db:migrate && exec node dist/src/main' } : {}),
      // With the option migrations Prisma replaces the sqlite3 script with prisma migrate deploy over the SQL in databases/<file>/prisma.
      'db:migrate': names
        .map((name) =>
          viaPrisma
            ? `mkdir -p data && prisma migrate deploy --config ${migrateConfigPath(name)}`
            : `sh ${up}databases/${name}/migrate.sh`,
        )
        .join(' && '),
    },
  });

  // The part of the README that genara/nestjs writes for the logic: how the service reaches its tables.
  const readmePath = at('README.md');
  const readme = nest && viaPrisma ? await ctx.workspace.read(readmePath) : null;
  if (nest && viaPrisma) for (const file of files) ctx.log('info', `${at('src')}: the services have the client this.${fieldName(file.name)}, address in ${envKey(file.name)}${total === 1 ? ' or DATABASE_URL' : ''}; a broken unique or reference answers 409, a missing row 404`);
  if (readme !== null && !readme.includes(README_TITLE)) await ctx.workspace.write(readmePath, addDatabaseNote(readme, files, ctx.specData.tables ?? {}, total === 1));
  if (nest) await applyStandardMethods(ctx, unit, files.map((file) => ({ file, client: describeClient(file.name) })));

  const envPath = at('.env-example');
  const env = await ctx.workspace.read(envPath);
  if (env !== null) {
    const missing = names.filter((name) => !env.includes(`${envKey(name)}=`));
    if (missing.length > 0) await ctx.workspace.write(envPath, `${env === '' || env.endsWith('\n') ? env : `${env}\n`}${missing.map((name) => `${envKey(name)}=${defaultUrl(name)}\n`).join('')}`);
  }
}
