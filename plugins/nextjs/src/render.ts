import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { buildCheck } from './access.js';
import type { Method, ServiceClass } from './locate.js';
import type { RouteAccess } from './route-access.js';

type Spec = PluginContext['specData'];
type Service = Spec['services'][string];
type Endpoint = Spec['endpoints'][string];

export const buildFolder = (service: Service): string => HELPERS.kebab(service.name);

/** An import per class: the methods of one file may stand in several classes. */
const buildTypeImports = (methods: Method[], root: string): string =>
  [...new Set(methods.map((method) => `import type { ${method.className} } from '${root}${method.module}';\n`))].sort().join('');

/** The call of a method on the instance the app holds. */
const buildCall = (method: Method): string => `(await getService<${method.className}>(${JSON.stringify(method.module)})).${method.name}`;

// A path segment such as :projectId; the rest is a literal segment.
const PARAM_SEGMENT = /^:([A-Za-z_][A-Za-z0-9_]*)$/;

/** /projects/:projectId/services becomes projects/[projectId]/services; the root becomes an empty string. */
export function buildRoutePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      const param = PARAM_SEGMENT.exec(segment);
      return param ? `[${param[1]}]` : segment;
    })
    .join('/');
}

/** Folders between a file at src/app/<routePath>/<file> and src/, plus the base the file type adds. */
const countDepth = (routePath: string, base: number): number => base + (routePath === '' ? 0 : routePath.split('/').length);

const buildUp = (levels: number): string => '../'.repeat(levels);

// Pages are server components: they ask the service for its data and show what comes back, or why there is none yet.
export function buildPageTsx(method: Method, access?: RouteAccess): string {
  const check = buildCheck(access, 'await headers()');
  const routePath = buildRoutePath(method.endpoint.path);
  // A page has the parameters of its path and the query, no body and no headers of an API call.
  const args = method.args.map((arg) => (arg.includes('context.params') ? arg.replace('context.params', 'params') : arg.includes('searchParams') ? 'await searchParams' : '{}'));
  const props = ['params', 'searchParams'].filter((prop) => args.some((arg) => arg.includes(`await ${prop}`)));
  const root = buildUp(countDepth(routePath, 1));
  return `${check ? `import { headers } from 'next/headers';\nimport { checkCaller } from '${root}server/access';\n` : ''}import { getService } from '${root}server/app';
${buildTypeImports([method], root)}import { DataView } from '${buildUp(countDepth(routePath, 1) - 1)}${routePath === '' ? './' : ''}data-view';

export const dynamic = 'force-dynamic';

export default async function Page(${props.length === 0 ? '' : `{ ${props.join(', ')} }: { ${props.map((prop) => `${prop}: Promise<Record<string, string>>`).join('; ')} }`}) {
  let data: unknown = null;
  let problem: string | null = null;
  try {
${check ? `    ${check}\n` : ''}    data = await ${buildCall(method)}(${args.map((arg) => `(${arg}) as never`).join(', ')});
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  return (
    <main>
      <h1>{${JSON.stringify(method.endpoint.name)}}</h1>
      <p>{${JSON.stringify(`${method.endpoint.method} ${method.endpoint.path}`)}}</p>
      {problem ? <p role="alert">{problem}</p> : <DataView data={data} />}
    </main>
  );
}
`;
}

const READ_BODY = `// An empty or invalid body is the same as no body.
async function readBody(request: Request): Promise<unknown> {
  return request.json().catch(() => ({}));
}

`;

export function buildRouteTs(methods: Method[], access?: ReadonlyMap<string, RouteAccess>): string {
  const first = methods[0]!;
  const routePath = buildRoutePath(first.endpoint.path);
  const root = buildUp(countDepth(routePath, 3));
  const handlers = methods.map((method) => {
    // Only what the method takes: an unused parameter would be one more thing to take out.
    const check = buildCheck(access?.get(method.endpoint.id!), 'request.headers');
    const reads = [...method.args, check ?? ''].join(' ');
    const call = `${buildCall(method)}(${method.args.map((arg) => `(${arg}) as never`).join(', ')})`;
    const context = reads.includes('context.params') ? 'context: { params: Promise<Record<string, string>> }' : '';
    const request = context !== '' || reads.includes('request') ? `${reads.includes('request') ? 'request' : '_request'}: Request` : '';
    return `export async function ${method.endpoint.method}(${[request, context].filter(Boolean).join(', ')}) {
  return handle(async () => ${check ? `{\n    ${check}\n    return ` : ''}${call}${check ? ';\n  }' : ''});
}`;
  });
  const isChecked = methods.some((method) => buildCheck(access?.get(method.endpoint.id!), '') !== undefined);
  return `${isChecked ? `import { checkCaller } from '${root}server/access';\n` : ''}import { getService } from '${root}server/app';
${buildTypeImports(methods, root)}
export const dynamic = 'force-dynamic';

${methods.some((method) => method.args.some((arg) => arg.includes('readBody'))) ? READ_BODY : ''}// A Nest exception carries its status; anything else is a 500.
async function handle(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json((await run()) ?? null);
  } catch (error) {
    const status = typeof (error as { getStatus?: () => number }).getStatus === 'function' ? (error as { getStatus: () => number }).getStatus() : 500;
    return Response.json({ message: error instanceof Error ? error.message : String(error) }, { status${isChecked ? ", headers: status === 401 ? { 'www-authenticate': 'Bearer' } : undefined" : ''} });
  }
}

${handlers.join('\n\n')}
`;
}

/** The classes the pages, routes and commands ask for. Two of one name are told apart by their module, which is also their key. */
export function buildAppTs(databases: string[], classes: ServiceClass[]): string {
  const seen = new Map<string, number>();
  const named = classes.map((entry) => {
    const count = (seen.get(entry.className) ?? 0) + 1;
    seen.set(entry.className, count);
    return { ...entry, alias: count === 1 ? entry.className : `${entry.className}${count}` };
  });
  return `import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule } from '../app.module';
import { prepareData } from './data';
${named.map((entry) => `import { ${entry.alias === entry.className ? entry.alias : `${entry.className} as ${entry.alias}`} } from '../${entry.module}';\n`).join('')}
const DATABASES: string[] = ${JSON.stringify(databases)};

type Holder = { genaraApp?: Promise<INestApplicationContext>; genaraServices?: Record<string, unknown> };

// Next bundles every route on its own, so a service class differs per bundle; the instances are shared by the path of their module instead.
const holder = globalThis as unknown as Holder;

async function start(): Promise<INestApplicationContext> {
  await prepareData(DATABASES);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  holder.genaraServices = {
${named.map((entry) => `    ${JSON.stringify(entry.module)}: app.get(${entry.alias}),\n`).join('')}  };
  return app;
}

export const getApp = (): Promise<INestApplicationContext> => {
  // A failed start must not stay cached: the next request tries again.
  holder.genaraApp ??= start().catch((error: unknown) => {
    holder.genaraApp = undefined;
    throw error;
  });
  return holder.genaraApp;
};

export async function getService<T>(module: string): Promise<T> {
  await getApp();
  return holder.genaraServices![module] as T;
}
`;
}

export const DATA_TS = `import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createClient } from '@libsql/client';

// Database env key of the SQLite plugin: the name in capitals, dashes as underscores, then _DATABASE_URL.
const buildEnvKey = (name: string): string => \`\${name.toUpperCase().replace(/-/g, '_')}_DATABASE_URL\`;

const dataDir = (): string => process.env.GENARA_DATA_DIR ?? join(homedir(), '.genara', 'data');

// Next to the executable after a build, in the working tree during development; the SQL the sqlite plugin writes.
function findMigrationsRoot(): string {
  const shipped = join(dirname(process.execPath), 'app', 'databases');
  return existsSync(shipped) ? shipped : join(process.cwd(), 'databases');
}

// Every database file lives in the data folder; each migration runs once and is remembered in the file.
export async function prepareData(databases: string[]): Promise<void> {
  mkdirSync(dataDir(), { recursive: true });
  for (const name of databases) {
    const key = buildEnvKey(name);
    process.env[key] ??= \`file:\${join(dataDir(), \`\${name}.db\`)}\`;
    const folder = join(findMigrationsRoot(), name, 'prisma', 'migrations');
    if (!existsSync(folder)) continue;
    const client = createClient({ url: process.env[key]! });
    try {
      await client.execute('CREATE TABLE IF NOT EXISTS _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
      const done = new Set((await client.execute('SELECT name FROM _genara_migrations')).rows.map((row) => String(row.name)));
      const pending = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !done.has(entry.name))
        .map((entry) => entry.name)
        .sort();
      for (const migration of pending) {
        await client.executeMultiple(readFileSync(join(folder, migration, 'migration.sql'), 'utf8'));
        await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [migration, new Date().toISOString()] });
      }
    } finally {
      client.close();
    }
  }
}
`;

/** The header links every page whose path has no parameter; the others need a value nobody knows here. */
export const buildLayoutTsx = (title: string, pages: Method[]): string => `import type { ReactNode } from 'react';

export const metadata = { title: ${JSON.stringify(title)} };

const STYLE = \`
  body { font-family: system-ui, sans-serif; margin: 0; color: #172029; background: #f3f6f8; }
  header { background: #fff; border-bottom: 1px solid #d5dde3; padding: 12px 24px; display: flex; gap: 24px; align-items: baseline; }
  header a { color: #146c7a; text-decoration: none; }
  main { max-width: 1100px; margin: 24px auto; padding: 0 24px; }
  table { border-collapse: collapse; width: 100%; background: #fff; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid #e3e9ee; vertical-align: top; font-size: 14px; }
  th { background: #eef2f5; }
  pre { background: #fff; padding: 12px; overflow: auto; }
  [role=alert] { color: #9a5b00; }
\`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <style>{STYLE}</style>
      </head>
      <body>
        <header>
          <strong>{${JSON.stringify(title)}}</strong>
${pages
  .filter((page) => page.endpoint.path !== '/' && !page.endpoint.path.includes(':'))
  .map((page) => `          <a href=${JSON.stringify(page.endpoint.path)}>{${JSON.stringify(page.endpoint.name)}}</a>\n`)
  .join('')}        </header>
        {children}
      </body>
    </html>
  );
}
`;

// Arrays of records become a table with links to the project pages, a record a list of fields, the rest JSON.
export const DATA_VIEW_TSX = `import type { ReactNode } from 'react';

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);

// A text that starts with a slash is a path of this app and becomes a link.
const showCell = (value: unknown): ReactNode =>
  value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : typeof value === 'string' && value.startsWith('/') ? <a href={value}>{value}</a> : String(value);

export function DataView({ data }: { data: unknown }) {
  if (Array.isArray(data) && data.every(isRow)) {
    const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
    if (data.length === 0) return <p>Nothing here yet.</p>;
    return (
      <table>
        <thead>
          <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {data.map((row, index) => (
            <tr key={index}>
              {columns.map((column) => (
                <td key={column}>{column === 'name' && typeof row.href === 'string' ? <a href={row.href}>{showCell(row[column])}</a> : showCell(row[column])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (isRow(data)) {
    return (
      <table>
        <tbody>
          {Object.entries(data).map(([key, value]) => (
            <tr key={key}>
              <th>{key}</th>
              <td>{showCell(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return <pre>{JSON.stringify(data, null, 2)}</pre>;
}
`;

export const buildNextConfig = (isChecked: boolean): string => `// The Nest app and its database client run as plain Node modules, not bundled by Next.
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: [
${isChecked ? "    '@nestjs/authentication',\n    '@nestjs/authorization',\n" : ''}    '@nestjs/common',
    '@nestjs/core',
    '@nestjs/platform-express',
    '@prisma/client',
    '@prisma/adapter-libsql',
    'class-transformer',
    'class-validator',
    'reflect-metadata',
  ],
};

export default nextConfig;
`;

// Whitespace between the words of an endpoint name.
const WORD_GAP = /\s+/;

/** Command words after the first word of the endpoint name: "genara plugin dev" is the command "plugin dev". */
export const buildCommandName = (endpoint: Endpoint): string => endpoint.name.split(WORD_GAP).slice(1).join(' ');

export function buildCliMainTs(methods: Method[], program: string): string {
  const commands = methods
    .map((method) => ({ method, name: buildCommandName(method.endpoint) }))
    .filter((command) => command.name !== '' && command.name !== 'serve');
  const table = commands.map(({ name, method }) => `  [${JSON.stringify(name)}, ${JSON.stringify(method.module)}, ${JSON.stringify(method.name)}],\n`).join('');
  return `import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getApp, getService } from '../server/app';

const PROGRAM = ${JSON.stringify(program)};

// Command words to the module of a service class and the method that runs them.
const COMMANDS: [string, string, string][] = [
${table}];

// A flag such as --port: letters, digits and dashes after two dashes.
const FLAG = /^--([A-Za-z][A-Za-z0-9-]*)$/;

function readFlags(words: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < words.length; index += 1) {
    const match = FLAG.exec(words[index]!);
    if (!match) continue;
    const next = words[index + 1];
    if (next !== undefined && !FLAG.test(next)) {
      flags[match[1]!] = next;
      index += 1;
    } else {
      flags[match[1]!] = true;
    }
  }
  return flags;
}

// Next ships beside the executable after a build, or in the working tree during development.
function serve(flags: Record<string, string | boolean>): void {
  const port = String(flags.port ?? process.env.PORT ?? 3000);
  const host = String(flags.host ?? process.env.HOST ?? '127.0.0.1');
  const built = join(dirname(process.execPath), 'app', 'server.js');
  const child = existsSync(built)
    ? spawn('node', [built], { stdio: 'inherit', env: { ...process.env, PORT: port, HOSTNAME: host } })
    : spawn('bunx', ['next', 'dev', '-H', host, '-p', port], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
}

async function main(): Promise<void> {
  const words = process.argv.slice(2);
  const flags = readFlags(words);
  const text = words.filter((word, index) => !FLAG.test(word) && !FLAG.test(words[index - 1] ?? '')).join(' ');
  if (text === 'serve') return serve(flags);
  const command = COMMANDS.find(([name]) => text === name);
  if (!command) {
    console.error(\`\${PROGRAM}: unknown command "\${text}". Commands: serve\${COMMANDS.map(([name]) => \`, \${name}\`).join('')}\`);
    process.exit(2);
  }
  const app = await getApp();
  const target = await getService<Record<string, (flags: Record<string, string | boolean>) => Promise<unknown>>>(command[1]);
  const result = await target[command[2]]!(flags);
  if (result !== undefined) console.log(JSON.stringify(result, null, 2));
  await app.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
`;
}
