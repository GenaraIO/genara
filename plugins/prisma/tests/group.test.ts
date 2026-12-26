import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import monolithManifestJson from '@genara/nestjs/plugin.json';
import monolithModule from '@genara/nestjs/src/apply';
import postgresqlManifestJson from '@genara/postgresql/plugin.json';
import postgresqlModule from '@genara/postgresql/src/apply';

type ProjectSpecification = PluginContext['specData'];

// The whole project as one app: a workload that holds every service, in services/app.
const rootApp = (specData: ProjectSpecification): ProjectSpecification =>
  ({
    ...specData,
    workloads: workloadsOf([{ name: 'app', serviceIds: Object.keys(specData.services ?? {}) }]),
    plugins: [
      ...((specData as { plugins?: unknown[] }).plugins ?? []),
      { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
    ],
  }) as ProjectSpecification;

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

const buildSpec = (withPostgres = true): ProjectSpecification =>
  ({
    ...MINI_SPEC,
    databases: {
      ...(withPostgres
        ? {
            d1: { name: 'order-db', engine: 'postgresql', createdAt: now, updatedAt: now },
            d2: { name: 'userdb', engine: 'postgresql', createdAt: now, updatedAt: now },
          }
        : {}),
      d3: { name: 'eventsdb', engine: 'mongodb', createdAt: now, updatedAt: now },
    },
    tables: withPostgres
      ? {
          t1: buildTable('d1', 'orders', [{ columnIds: ['c-ref'], targetTableId: 't2', targetColumnIds: ['c-id'] }]),
          t2: buildTable('d1', 'customers'),
          t3: buildTable('d2', 'users'),
        }
      : {},
  }) as unknown as ProjectSpecification;

const buildStack = (specData: ProjectSpecification): StackInput => ({
  plugins: [
    { manifest: load(monolithManifestJson), module: monolithModule },
    { manifest: load(postgresqlManifestJson), module: postgresqlModule },
    { manifest: load(manifestJson), module },
  ],
  services: [],
  spec: stubSpec(),
  specData: rootApp(specData),
});

async function render(specData: ProjectSpecification): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData));
  expect(result.errors).toEqual([]);
  return store;
}

describe('genara/prisma in the whole project as one app', () => {
  it('writes one schema and one client service per PostgreSQL database, the migrations stay in databases/', async () => {
    const store = await render(buildSpec());
    expect(store.read('services/app/prisma/order-db/schema.prisma')).toContain('model Orders {');
    expect(store.read('services/app/prisma/order-db/schema.prisma')).toContain('@relation("orders_ref_fkey"');
    expect(store.read('services/app/prisma/userdb/schema.prisma')).toContain('model Users {');
    expect(store.read('services/app/src/order-db.prisma.service.ts')).toContain('export class OrderDbPrismaService extends PrismaClient');
    expect(store.read('services/app/src/order-db.prisma.service.ts')).toContain('process.env.ORDER_DB_DATABASE_URL');
    expect(store.read('services/app/src/userdb.prisma.service.ts')).toContain('USERDB_DATABASE_URL');
    expect(store.read('services/app/prisma.config.ts')).toContain('schema: "prisma/order-db/schema.prisma"');
    expect(store.read('databases/order-db/migrations/migration_lock.toml')).toContain('provider = "postgresql"');
    expect(store.read('databases/order-db/Dockerfile.migrate')).toContain('prisma", "migrate", "deploy"');
    expect(store.list().some((path) => path.includes('/prisma/') && path.endsWith('Dockerfile.migrate'))).toBe(false);
  });

  it('puts the databases of a group of genara/postgresql into one schema and one client', async () => {
    const specData = buildSpec();
    (specData as { plugins?: unknown[] }).plugins = [{ id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'main', databaseIds: ['d1', 'd2'] }] }, rules: {} }, serviceIds: [] }];
    const store = await render(specData);
    expect(store.read('services/app/prisma/main/schema.prisma')).toContain('model Users {');
    expect(store.read('services/app/prisma/main/schema.prisma')).toContain('model Orders {');
    expect(store.read('services/app/src/main.prisma.service.ts')).toContain('MAIN_DATABASE_URL');
    expect(store.read('services/app/prisma/order-db/schema.prisma')).toBeNull();
  });

  it('stores a list column through the list type genara/postgresql offers', async () => {
    const specData = buildSpec();
    (specData.tables as Record<string, { columns: unknown[] }>).t1!.columns.push({ id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/postgresql/array' });
    expect(await render(specData).then((store) => store.read('services/app/prisma/order-db/schema.prisma'))).toContain('tags String[]');
  });

  it('ignores the mongodb database', async () => {
    const store = await render(buildSpec());
    expect(store.list().some((path) => path.includes('eventsdb'))).toBe(false);
    expect(store.read('services/app/.env-example')).not.toContain('EVENTSDB');
  });

  it('registers every client service as a provider of the app module', async () => {
    const appModule = (await render(buildSpec())).read('services/app/src/app.module.ts')!;
    expect(appModule).toContain('OrderDbPrismaService');
    expect(appModule).toContain('UserdbPrismaService');
    expect(appModule).toContain("from './order-db.prisma.service'");
    expect(appModule).toContain('providers: [');
  });

  it('merges dependencies and the generate script into package.json, keeping the app keys', async () => {
    const pkg = JSON.parse((await render(buildSpec())).read('services/app/package.json')!);
    expect(pkg.dependencies['@prisma/client']).toBe('^7.8.0');
    expect(pkg.dependencies['@nestjs/core']).toBeDefined();
    expect(pkg.scripts.build).toBe('nest build');
    expect(pkg.scripts['prisma:generate']).toBe(
      'prisma generate --schema prisma/order-db/schema.prisma && prisma generate --schema prisma/userdb/schema.prisma',
    );
  });

  it('lists one env key per database', async () => {
    expect((await render(buildSpec())).read('services/app/.env-example')).toBe('PORT=\n\nHOST=\n\nORDER_DB_DATABASE_URL=\n\nUSERDB_DATABASE_URL=\n');
  });

  it('writes nothing of its own for a project without postgresql databases', async () => {
    const store = await render(buildSpec(false));
    expect(store.list().some((path) => path.startsWith('services/app/prisma/') || path.endsWith('.prisma.service.ts'))).toBe(false);
    expect(store.read('services/app/prisma.config.ts')).toBeNull();
    expect(store.read('services/app/.env-example')).not.toContain('DATABASE_URL');
    expect(store.read('services/app/src/app.module.ts')).not.toContain('PrismaService');
  });

  it('is deterministic and idempotent over its own output', async () => {
    await assertDeterministic(buildStack(buildSpec()));
    const store = new MemoryStore();
    await runStack(store, buildStack(buildSpec()));
    const before = Object.fromEntries(store.list().map((path) => [path, store.read(path)]));
    const second = await runStack(store, buildStack(buildSpec()));
    expect(second.errors).toEqual([]);
    expect(Object.fromEntries(store.list().map((path) => [path, store.read(path)]))).toEqual(before);
  });
});
