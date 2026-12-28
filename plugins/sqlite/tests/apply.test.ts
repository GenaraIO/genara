import { Database } from 'bun:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, installAll, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';

type ProjectSpecification = PluginContext['specData'];

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const now = new Date('2026-01-01T00:00:00.000Z');
const buildTable = (databaseId: string, name: string, foreignKeys: unknown[] = []) => ({
  databaseId,
  name,
  columns: [
    { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
    { id: 'c-ref', name: 'ref', type: 'uuid' },
  ],
  foreignKeys,
});

const buildSpec = (groups?: unknown[]): ProjectSpecification =>
  ({
    ...MINI_SPEC,
    databases: {
      d1: { name: 'order-db', engine: 'postgresql', createdAt: now, updatedAt: now },
      d2: { name: 'userdb', engine: 'postgresql', createdAt: now, updatedAt: now },
      d3: { name: 'eventsdb', engine: 'mongodb', createdAt: now, updatedAt: now },
    },
    tables: {
      t1: buildTable('d1', 'orders', [{ columnIds: ['c-ref'], targetTableId: 't3', targetColumnIds: ['c-id'] }]),
      t2: buildTable('d1', 'customers'),
      t3: buildTable('d2', 'users'),
    },
    plugins: groups === undefined ? [] : [{ id: 'genara/sqlite', version: '0.1.0', configuration: { options: { groups }, rules: {} } }],
  }) as unknown as ProjectSpecification;

// A double for genara/prisma: genara/sqlite only reads that it is installed with its option migrations on.
const prismaMigrations = {
  manifest: load({ manifestVersion: 2, id: 'genara/prisma', version: '4.18.0', displayName: 'prisma', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', contributes: { options: [{ kind: 'boolean', key: 'migrations', label: 'Migrations', default: true }] } }),
  module: { apply: async () => {} },
};

const buildStack = (specData: ProjectSpecification, withPrismaMigrations = false): StackInput => ({
  plugins: [{ manifest: load(manifestJson), module }, ...(withPrismaMigrations ? [prismaMigrations] : [])],
  services: [],
  spec: stubSpec(),
  specData,
});

async function render(specData: ProjectSpecification, withPrismaMigrations = false): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData, withPrismaMigrations));
  expect(result.errors).toEqual([]);
  return store;
}

// The appended migrations come from the transition step, which runStack does not run: call it with a recording workspace.
async function migrationsOf(specData: ProjectSpecification, before: ProjectSpecification | null = null, withPrismaMigrations = false): Promise<Map<string, string>> {
  const written = new Map<string, string>();
  const manifest = load(manifestJson);
  const plugins = new Map([['genara/sqlite', { manifest, artifactId: 'genara/sqlite' }], ...(withPrismaMigrations ? [['genara/prisma', { manifest: prismaMigrations.manifest, artifactId: 'genara/prisma' }] as const] : [])]);
  const installed = [...plugins.values()];
  await (module as unknown as { transition: (ctx: unknown) => Promise<void> }).transition({
    specData: installAll(specData, installed),
    before: before && installAll(before, installed),
    plugins,
    workspace: { write: async (path: string, content: string) => void written.set(path, content) },
  });
  return written;
}

describe('genara/sqlite', () => {
  it('gives every relational database a file of its own without groups', async () => {
    const store = await render(buildSpec());
    const files = store.list().filter((path) => path.endsWith('/migrate.sh'));
    expect(files).toEqual(['databases/order-db/migrate.sh', 'databases/userdb/migrate.sh']);
    expect(store.read('databases/order-db/schema.sql')).toContain('CREATE TABLE "orders"');
    expect(store.read('databases/order-db/schema.sql')).not.toContain('"users"');
    expect(store.read('databases/userdb/schema.sql')).toContain('CREATE TABLE "users"');
    expect((await migrationsOf(buildSpec())).get('databases/order-db/migrations/0_init/migration.sql')).toContain('CREATE TABLE "customers"');
    expect(store.read('databases/order-db/migrations/migration_lock.toml')).toContain('provider = "sqlite"');
  });

  it('ignores the mongodb database', async () => {
    const store = await render(buildSpec());
    expect(store.list().some((path) => path.includes('eventsdb'))).toBe(false);
  });

  it('puts the databases of a group into one file, a foreign key between them stays a real one', async () => {
    const store = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]));
    expect(store.list().filter((path) => path.startsWith('databases/')).every((path) => path.startsWith('databases/main/'))).toBe(true);
    const sql = (await migrationsOf(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]))).get('databases/main/migrations/0_init/migration.sql')!;
    expect(sql).toContain('CREATE TABLE "users"');
    expect(sql).toContain('CREATE TABLE "orders"');
    expect(sql).toContain('FOREIGN KEY ("ref") REFERENCES "users" ("id")');
    expect(store.read('databases/main/migrate.sh')).toContain('MAIN_DATABASE_URL');
    expect(store.read('databases/main/Dockerfile.migrate')).toContain('docker build -f databases/main/Dockerfile.migrate .');
  });

  it('keeps a foreign key across two files as a plain column', async () => {
    expect((await migrationsOf(buildSpec())).get('databases/order-db/migrations/0_init/migration.sql')).not.toContain('REFERENCES "users"');
  });

  it('names a database outside the groups after itself and drops an id the spec no longer has', async () => {
    const store = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'gone'] }]));
    expect(store.list().filter((path) => path.endsWith('/migrate.sh'))).toEqual(['databases/main/migrate.sh', 'databases/userdb/migrate.sh']);
  });

  it('refuses a group with the name of a database in no group', async () => {
    const result = await runStack(new MemoryStore(), buildStack(buildSpec([{ name: 'userdb', databaseIds: ['d1'] }])));
    expect(result.errors.join('\n')).toContain('Two database files would be named "userdb"');
  });

  it('reads DATABASE_URL only when there is one file', async () => {
    const one = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]));
    expect(one.read('databases/main/migrate.sh')).toContain('${MAIN_DATABASE_URL:-${DATABASE_URL:-file:./data/main.db}}');
    const two = await render(buildSpec());
    expect(two.read('databases/userdb/migrate.sh')).not.toContain('${DATABASE_URL:-');
    expect(two.read('databases/userdb/migrate.sh')).toContain('${USERDB_DATABASE_URL:-file:./data/userdb.db}');
  });

  it('writes the same files twice', async () => {
    await assertDeterministic(buildStack(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }])));
  });

  it('refuses a list column, SQLite offers no list type', async () => {
    const specData = buildSpec();
    (specData.tables as Record<string, { columns: unknown[] }>).t1!.columns.push({ id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/monolith-postgres/array' });
    const result = await runStack(new MemoryStore(), buildStack(specData));
    expect(result.errors.join('\n')).toContain('no installed plugin offers the list type "genara/monolith-postgres/array"');
  });

  it('writes nothing for a project without a relational database', async () => {
    const specData = buildSpec();
    specData.tables = {} as never;
    specData.databases = { d3: specData.databases!.d3 } as never;
    expect((await render(specData)).list().filter((path) => path.startsWith('databases/'))).toEqual([]);
  });
});

describe('migrate.sh', () => {
  it('creates the file and its folder, applies each migration once and survives a second run', async () => {
    const store = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]));
    const root = mkdtempSync(join(tmpdir(), 'genara-sqlite-'));
    try {
      const files = new Map(store.list().filter((entry) => entry.startsWith('databases/main/')).map((entry) => [entry, store.read(entry)!]));
      for (const [path, content] of await migrationsOf(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]))) files.set(path, content);
      for (const [path, content] of files) {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), content);
      }
      const run = () => execFileSync('sh', [join(root, 'databases/main/migrate.sh')], { cwd: root, env: { ...process.env, MAIN_DATABASE_URL: `file:${join(root, 'var/db/main.db')}` }, encoding: 'utf8' });
      expect(run()).toContain('applied 0_init');
      expect(run()).toBe('');
      const db = new Database(join(root, 'var/db/main.db'), { readonly: true });
      const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((row) => row.name);
      expect(tables).toEqual(['_genara_migrations', 'customers', 'orders', 'users']);
      db.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('with genara/prisma deploying the migrations', () => {
  it('writes the SQL and the lock where Prisma reads them, and no script or image of its own', async () => {
    const store = await render(buildSpec(), true);
    expect(store.read('databases/order-db/prisma/migrations/migration_lock.toml')).toContain('provider = "sqlite"');
    expect(store.list().filter((path) => path.endsWith('migrate.sh') || path.endsWith('Dockerfile.migrate'))).toEqual([]);
    expect(store.read('databases/order-db/migrations/migration_lock.toml')).toBeNull();
    expect(store.read('databases/order-db/schema.sql')).toContain('CREATE TABLE "customers"');
    expect((await migrationsOf(buildSpec(), null, true)).get('databases/order-db/prisma/migrations/0_init/migration.sql')).toContain('CREATE TABLE "customers"');
  });

  it('keeps its own script when the option migrations of genara/prisma is off', async () => {
    const specData = buildSpec();
    (specData as { plugins: unknown[] }).plugins = [{ id: 'genara/prisma', version: '4.18.0', configuration: { options: { migrations: false }, rules: {} } }];
    const store = await render(specData, true);
    expect(store.read('databases/order-db/migrate.sh')).not.toBeNull();
    expect(store.read('databases/order-db/prisma/migrations/migration_lock.toml')).toBeNull();
  });

  it('appends a sync migration to the same folder', async () => {
    const before = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
    const after = structuredClone(before);
    (after.tables as Record<string, unknown>).t9 = buildTable('d2', 'notes');
    const [path] = [...(await migrationsOf(after, before, true)).keys()];
    expect(path).toMatch(/^databases\/main\/prisma\/migrations\/\d{14}_genara_[0-9a-f]{8}\/migration\.sql$/);
  });
});

describe('the migrations of a sync', () => {
  it('appends one migration with the new table and nothing when the tables did not change', async () => {
    const before = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
    const after = structuredClone(before);
    (after.tables as Record<string, unknown>).t9 = buildTable('d2', 'notes');
    const written = await migrationsOf(after, before);
    expect([...written.keys()]).toHaveLength(1);
    const [path, sql] = [...written][0]!;
    expect(path).toMatch(/^databases\/main\/migrations\/\d{14}_genara_[0-9a-f]{8}\/migration\.sql$/);
    expect(sql).toContain('CREATE TABLE "notes"');
    expect((await migrationsOf(before, before)).size).toBe(0);
  });
});
