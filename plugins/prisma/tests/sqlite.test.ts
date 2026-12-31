import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connectionsOf, db, fn, installAll, runStack, type StackInput, stubSpec, withDatabase, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { injectClients } from '../src/sqlite/apply-sqlite';
import { renderSchema } from '../src/sqlite/schema';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import sqliteManifestJson from '@genara/sqlite/plugin.json';
import sqliteModule from '@genara/sqlite/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

type Spec = typeof MINI_SPEC;

const stack = (specData: Spec): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(sqliteManifestJson), module: sqliteModule },
    { manifest: load(manifestJson), module, config: { options: { migrations: (specData as { plugins?: unknown[] }).plugins?.includes(scriptRef) ? false : true } as never } },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

const withPlugins = (specData: Spec, extra: unknown[]): Spec => ({ ...specData, plugins: [...((specData as { plugins?: unknown[] }).plugins ?? []), ...extra] }) as Spec;
const sqliteRef = (groups: unknown[] = []) => ({ id: 'genara/sqlite', version: '0.1.0', configuration: { options: { groups }, rules: {} } });
// The option migrations off, for genara/prisma and for genara/sqlite, which reads it from the spec.
const scriptRef = { id: 'genara/prisma', version: '4.18.0', configuration: { options: { migrations: false }, rules: {} } };
const nestRef = { id: 'genara/nestjs', version: '0.7.0', configuration: { options: {}, rules: {} } };

const withTable = withDatabase(MINI_SPEC, 'svc-api', 'billing-api');

describe('genara/prisma with genara/sqlite', () => {
  it('keeps the generated client and the data files out of Git, once, below the lines of the framework', async () => {
    const store = new MemoryStore();
    for (let run = 0; run < 2; run += 1) expect((await runStack(store, stack(withPlugins(withTable, [sqliteRef()])))).errors).toEqual([]);
    const ignored = store.read('services/billing-api/.gitignore')!;
    expect(ignored).toContain('/node_modules\n');
    expect(ignored.endsWith('\n\n# prisma\n/prisma/**/generated/\n/data/*.db*\n')).toBe(true);
    expect(ignored.split('# prisma').length).toBe(2);
  });

  it('writes a schema, a client and a global persistence module for the file the service reaches', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withPlugins(withTable, [sqliteRef()])));
    expect(result.errors).toEqual([]);
    expect(store.read('services/billing-api/prisma/billing-api/schema.prisma')).toContain('provider = "sqlite"');
    const client = store.read('services/billing-api/src/billing-api.prisma.service.ts')!;
    expect(client).toContain('export class BillingApiPrismaService extends PrismaClient');
    expect(client).toContain("process.env.BILLING_API_DATABASE_URL ?? process.env.DATABASE_URL ?? 'file:./data/billing-api.db'");
    expect(client).toContain("mkdirSync(dirname(url.slice('file:'.length)), { recursive: true })");
    expect(client).toContain('new PrismaLibSql({ url, timeout: wait }), transactionOptions: { maxWait: wait }');
    expect(client).toContain('Number(process.env.BILLING_API_DATABASE_WAIT_MS || 10000)');
    expect(store.read('services/billing-api/.env-example')).toContain('BILLING_API_DATABASE_WAIT_MS=10000\n');
    // No line starting with `const url = `: a url read at import would miss a variable set later.
    expect(client).not.toMatch(/^const url = /m);
    expect(client).toContain('    const url = readUrl();');
    // The start names a file nobody migrated (benchmark).
    expect(client).toContain('has no tables, so every query fails: run "bun run db:migrate" first');
    const persistence = store.read('services/billing-api/src/persistence.module.ts')!;
    expect(persistence).toContain('@Global()');
    expect(persistence).toContain('exports: [BillingApiPrismaService]');
    expect(store.read('services/billing-api/src/app.module.ts')).toContain('PersistenceModule');
    // A unique column of the model that is broken was a 500 (benchmark).
    expect(store.read('services/billing-api/src/app.module.ts')).toContain('PrismaErrorModule');
    expect(store.read('services/billing-api/src/prisma-error.filter.ts')).toContain("P2002: () => new ConflictException(");
    // Without a line in the log an agent looked for the 409 of a refused delete in its own code (benchmark).
    expect(store.read('services/billing-api/src/prisma-error.filter.ts')).toContain('this.log.warn(`${request?.method} ${request?.route?.path} answers ${answer.getStatus()}');
  });

  it('takes a connection from a function of the service into the database like one from its endpoint', async () => {
    const fromFunction = {
      ...withTable,
      functions: { 'f-close': { id: 'f-close', name: 'closeMonth', description: '', serviceId: 'svc-api' } },
      connections: connectionsOf([fn('f-close'), db('db-billing-api')]),
    } as Spec;
    const store = new MemoryStore();
    const result = await runStack(store, stack(withPlugins(fromFunction, [sqliteRef()])));
    expect(result.errors).toEqual([]);
    expect(store.read('services/billing-api/src/billing-api.prisma.service.ts')).toContain('export class BillingApiPrismaService extends PrismaClient');
  });

  it('injects the client into the service of every resource', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack(withPlugins(withTable, [sqliteRef()])))).errors).toEqual([]);
    // A service class in the folder of its name.
    const services = store.list().filter((path) => /^services\/billing-api\/src\/([^/]+)\/\1\.service\.ts$/.test(path));
    expect(services.length).toBeGreaterThan(0);
    for (const path of services) expect(store.read(path)).toContain("import { BillingApiPrismaService } from '../billing-api.prisma.service';");
  });

  it('generates the client before a build and a test, and migrates the files with db:migrate', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withPlugins(withTable, [sqliteRef(), scriptRef])));
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.scripts['prisma:generate']).toBe('prisma generate --schema prisma/billing-api/schema.prisma');
    expect(pkg.scripts.prebuild).toBe('bun run prisma:generate');
    expect(pkg.scripts['db:migrate']).toBe('sh ../../databases/billing-api/migrate.sh');
    expect(pkg.dependencies['@prisma/adapter-libsql']).toBe('^7.8.0');
    // Older ones have no busy timeout, and the generated client would not compile.
    expect(pkg.dependencies['@libsql/client']).toBe('^0.17.4');
    expect(pkg.dependencies['@nestjs/core']).toBeDefined();
  });

  it('writes the whole project as one app with a client in the module-free reach of every service', async () => {
    const specData = withPlugins({ ...withTable, workloads: workloadsOf([{ name: 'app', serviceIds: Object.keys(MINI_SPEC.services) }]) }, [sqliteRef(), scriptRef, nestRef]);
    const store = new MemoryStore();
    const result = await runStack(store, stack(specData));
    expect(result.errors).toEqual([]);
    expect(store.read('services/app/prisma/billing-api/schema.prisma')).toContain('provider = "sqlite"');
    expect(store.read('services/app/src/persistence.module.ts')).toContain('@Global()');
    const service = store.read('services/app/src/billing-api/invoices/invoices.service.ts')!;
    expect(service).toContain('billingApiPrisma: BillingApiPrismaService');
    expect(service).toContain("from '../../billing-api.prisma.service'");
    const pkg = JSON.parse(store.read('services/app/package.json')!);
    expect(pkg.scripts['db:migrate']).toBe('sh ../../databases/billing-api/migrate.sh');
    expect(store.read('services/app/prisma.billing-api.migrate.config.ts')).toBeNull();
  });

  it('migrates with prisma migrate deploy over the SQL of databases/<file>/prisma with the option migrations', async () => {
    const input = stack(withPlugins(withTable, [sqliteRef()]));
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);
    // What an agent otherwise looks up in the generated files (benchmark).
    const lines = Object.values(result.reports).flatMap((report) => report.log);
    expect(lines).toContain('info: 1 service(s), listening on PORT or 3020 and on HOST or every address; an invalid or unknown field answers 400');
    expect(lines).toContain('info: services/billing-api/src: the services have the client this.billingApiPrisma, address in BILLING_API_DATABASE_URL or DATABASE_URL; a broken unique or reference answers 409, a missing row 404');
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.scripts['db:migrate']).toBe('mkdir -p data && prisma migrate deploy --config prisma.billing-api.migrate.config.ts');
    // The start and the tests find a migrated file (benchmark).
    expect(pkg.scripts['start:prod']).toBe('bun run db:migrate && exec node dist/src/main');
    expect(pkg.scripts['prestart:prod']).toBeUndefined();
    expect(pkg.scripts.pretest).toBe('bun run prisma:generate && bun run db:migrate');
    const readme = store.read('services/billing-api/README.md')!;
    expect(readme).toContain('- billing-api: a SQLite file, its path in `BILLING_API_DATABASE_URL` or `DATABASE_URL`, `file:./data/billing-api.db` without it');
    // The schema and the code name the models: a long README is not read.
    expect(readme).not.toContain('findMany');
    // It holds no models on purpose; an agent filled it in and broke the migration (benchmark).
    expect(store.read('databases/billing-api/prisma/schema.prisma')).toContain('// Complete as it is');
    const config = store.read('services/billing-api/prisma.billing-api.migrate.config.ts')!;
    expect(config).toContain('schema: "../../databases/billing-api/prisma/schema.prisma"');
    expect(config).toContain('path: "../../databases/billing-api/prisma/migrations"');
    expect(config).toContain('url: process.env["BILLING_API_DATABASE_URL"] || process.env["DATABASE_URL"] || "file:./data/billing-api.db",');
    expect(store.read('databases/billing-api/prisma.config.ts')).toContain('schema: "prisma/schema.prisma"');
    expect(store.read('databases/billing-api/prisma/migrations/migration_lock.toml')).toContain('provider = "sqlite"');
    expect(store.read('databases/billing-api/Dockerfile.migrate')).toContain('prisma migrate deploy over databases/billing-api/prisma/migrations');
    expect(store.read('databases/billing-api/migrate.sh')).toBeNull();
  });

  it('writes into the SQL what a delete does to the rows that refer to the deleted one', async () => {
    const databaseId = Object.values(withTable.tables!)[0]!.databaseId;
    const column = (name: string, nullable = false) => ({ id: `c-${name}`, name, type: 'text', nullable });
    const reference = (name: string, onDelete?: string) => ({ columnIds: [`c-${name}`], targetTableId: 't-room', targetColumnIds: ['c-id'], ...(onDelete ? { onDelete } : {}) });
    const table = (name: string, columns: unknown[], foreignKeys: unknown[]) => ({ databaseId, name, columns: [{ ...column('id'), primaryKey: true }, ...columns], foreignKeys, indexes: [] });
    const tables = {
      ...withTable.tables,
      't-room': table('rooms', [], []),
      't-visit': table('visits', [column('room_id')], [reference('room_id')]),
      't-key': table('door_keys', [column('room_id')], [reference('room_id', 'Cascade')]),
      't-lamp': table('lamps', [column('room_id', true)], [reference('room_id')]),
    };
    const store = new MemoryStore();
    expect((await runStack(store, stack(withPlugins({ ...withTable, tables } as unknown as Spec, [sqliteRef()])))).errors).toEqual([]);
    let sql = '';
    const plugins = new Map([['genara/sqlite', { manifest: load(sqliteManifestJson), artifactId: 'genara/sqlite' }]]);
    const workspace = { write: async (path: string, content: string) => void (sql += path.endsWith('migration.sql') ? content : '') };
    await (sqliteModule as unknown as { transition: (ctx: unknown) => Promise<void> }).transition({ specData: installAll({ ...withTable, tables } as never, [...plugins.values()]), before: null, plugins, workspace });
    for (const [owner, action] of [['visits', 'RESTRICT'], ['door_keys', 'CASCADE'], ['lamps', 'SET NULL']])
      expect(sql).toContain(`"${owner}_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms" ("id") ON DELETE ${action}`);
  });

  it('keeps the name of an enum member that is named like its value', () => {
    const tables = { t: { databaseId: 'db', name: 'a', columns: [{ id: 'k', name: 'state', type: 'text', enumId: 'e', default: "'active'" }], foreignKeys: [] } } as never;
    const enums = { e: { name: 'State', kind: 'string' as const, members: [{ name: 'active', value: 'active' }, { name: 'On hold', value: 'on_hold' }] } };
    const schema = renderSchema(['db'], tables, { db: { name: 'db' } } as never, enums);
    expect(schema).toContain('enum State {\n  active\n  OnHold @map("on_hold")\n}\n');
    expect(schema).toContain('  state State @default(active)\n');
  });

  it('lets the client fill an id the model gives a PostgreSQL uuid generator, in a text column too', () => {
    const columns = [
      { id: 'c-id', name: 'id', type: 'text', primaryKey: true, default: 'gen_random_uuid()' },
      { id: 'c-ref', name: 'ref', type: 'uuid', default: 'gen_random_uuid()' },
      { id: 'c-at', name: 'created_at', type: 'timestamptz', default: 'now()' },
      { id: 'c-state', name: 'state', type: 'text', default: "'open'" },
      { id: 'c-data', name: 'data', type: 'jsonb', default: "'{}'" },
      { id: 'c-changed', name: 'updated_at', type: 'timestamptz' },
    ];
    const tables = { audit: { databaseId: 'db', name: 'audit', columns, foreignKeys: [] } } as unknown as Parameters<typeof renderSchema>[1];
    const databases = { db: { name: 'audit-db', engine: 'postgresql', kind: 'relational' } } as unknown as Parameters<typeof renderSchema>[2];
    const schema = renderSchema(['db'], tables, databases);
    expect(schema).toContain('  id String @id @default(uuid())\n');
    expect(schema).toContain('  ref String @default(uuid())\n');
    expect(schema).toContain('  created_at DateTime @default(now())\n');
    expect(schema).toContain('  state String @default("open")\n');
    expect(schema).toContain(`  data Json @default(dbgenerated("'{}'"))\n`);
    expect(schema).toContain('  updated_at DateTime @updatedAt\n');
    expect(schema).not.toContain('gen_random_uuid');
  });

  it('writes the same files twice', async () => {
    await assertDeterministic(stack(withPlugins(withTable, [sqliteRef()])));
  });
});

describe('injectClients', () => {
  const client = { field: 'libraryPrisma', type: 'LibraryPrismaService', from: './library.prisma.service' };

  it('adds a constructor to a class that has none', () => {
    const out = injectClients("import { Injectable } from '@nestjs/common';\n\n@Injectable()\nexport class BooksService {\n  async list() {}\n}\n", [client]);
    expect(out).toContain('export class BooksService {\n  constructor(private readonly libraryPrisma: LibraryPrismaService) {}\n\n  async list() {}');
    expect(out).toContain("import { LibraryPrismaService } from './library.prisma.service';");
  });

  it('puts the client after the parameters a constructor has', () => {
    const source = "import { Injectable, Inject, forwardRef } from '@nestjs/common';\n\n@Injectable()\nexport class LoansService {\n  constructor(\n    @Inject(forwardRef(() => BooksService)) private readonly books: Relation<BooksService>,\n  ) {}\n}\n";
    const out = injectClients(source, [client]);
    expect(out).toContain('private readonly books: Relation<BooksService>,\n    private readonly libraryPrisma: LibraryPrismaService,\n  ) {}');
  });

  it('leaves a class that holds the client alone', () => {
    const once = injectClients('@Injectable()\nexport class A {\n}\n', [client]);
    expect(injectClients(once, [client])).toBe(once);
  });
});

describe('genara/prisma with genara/sqlite and a service name nestjs writes in kebab case', () => {
  const songService = { ...withTable, services: { ...withTable.services, 'svc-api': { ...withTable.services['svc-api']!, name: 'Song Service' } } } as Spec;

  it('injects the client into the service classes of services/Song Service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withPlugins(songService, [sqliteRef()])));
    expect(result.errors).toEqual([]);
    const service = store.read('services/Song Service/src/invoices/invoices.service.ts')!;
    expect(service).toContain('constructor(private readonly billingApiPrisma: BillingApiPrismaService) {}');
  });
});

describe('the SQLite schema of tables with upper-case names', () => {
  const build = (name: string, column: string) => ({ databaseId: 'd', name, columns: [{ id: `${name}-key`, name: column, type: 'uuid', primaryKey: true }], foreignKeys: [] });
  const render = (tables: object) => renderSchema(['d'], tables as never, { d: { name: 'orders' } } as never);

  it('keeps them, and refuses two tables that become one model', () => {
    const schema = render({ a: build('UserProfile', 'UserId') });
    expect(schema).toContain('model UserProfile {\n  UserId String @id');
    expect(schema).toContain('@@map("UserProfile")');
    expect(() => render({ a: build('UserProfile', 'id'), b: build('user_profile', 'id') })).toThrow('both become the Prisma model UserProfile');
  });
});
