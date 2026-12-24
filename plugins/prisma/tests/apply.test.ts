import { createHash } from 'node:crypto';
import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  withDatabase,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import ciManifestJson from '@genara/gitlab-ci-yml/plugin.json';
import ciModule from '@genara/gitlab-ci-yml/src/apply';
import postgresqlManifestJson from '@genara/postgresql/plugin.json';
import postgresqlModule from '@genara/postgresql/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const withTable = withDatabase(MINI_SPEC, 'svc-api', 'billing-api');

const stack = (options: { ci?: boolean; prisma?: boolean; specData?: typeof MINI_SPEC } = {}): StackInput => {
  const plugins = [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(postgresqlManifestJson), module: postgresqlModule },
  ];
  if (options.ci !== false) plugins.push({ manifest: load(ciManifestJson), module: ciModule });
  if (options.prisma !== false) plugins.push({ manifest, module });
  return { plugins, services: [], spec: stubSpec(), specData: options.specData ?? MINI_SPEC };
};

describe('genara/prisma', () => {
  it('gives no Prisma client for a MongoDB database the workflows connect the service to', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData: withDatabase(withTable, 'svc-api', 'feeds', 'readwrite', 'mongodb') }));
    expect(result.errors).toEqual([]);
    expect(store.read('services/billing-api/prisma/schema.prisma')).toBe(store.read('databases/billing-api/prisma/schema.prisma')!);
    expect(store.read('services/billing-api/prisma/feeds/schema.prisma')).toBeNull();
  });

  it('adds exactly its three files to the service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    expect(store.read('services/billing-api/prisma/schema.prisma')).not.toBeNull();
    expect(store.read('services/billing-api/prisma.config.ts')).not.toBeNull();
    expect(store.read('services/billing-api/src/prisma.service.ts')).not.toBeNull();
  });

  it('answers a query that breaks a rule of the model with 409 or 404, on PostgreSQL too', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read('services/billing-api/src/app.module.ts')).toContain("import { PrismaErrorModule } from './prisma-error.filter';");
    expect(store.read('services/billing-api/src/prisma-error.filter.ts')).toContain('@Catch(PrismaClientKnownRequestError)');
  });

  // Recorded from the shared template's render before the file moved into this plugin: it must not change.
  it('writes prisma.service.ts byte for byte as the shared template did', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const content = store.read('services/billing-api/src/prisma.service.ts')!;
    expect(content.length).toBe(583);
    expect(createHash('sha256').update(content).digest('hex')).toBe('d11033b3f79788038d7dbd49b4856a9f59cdb0ecd9a1804f729f819650ff08e2');
  });

  it('weaves PrismaService back into the module the base rendered without it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const appModule = store.read('services/billing-api/src/app.module.ts')!;
    expect(appModule).toContain("import { PrismaService } from './prisma.service';");
    expect(appModule).toMatch(/providers: \[BillingApiService, PrismaService\]/);

    const serviceClass = store.read('services/billing-api/src/billing-api.service.ts')!;
    expect(serviceClass).toContain('constructor(private readonly prisma: PrismaService) {}');
  });

  it('injects PrismaService into the service of every resource when genara/nestjs writes a folder for each', async () => {
    const store = new MemoryStore();
    const input = stack();
    input.plugins[0] = { ...input.plugins[0]!, config: { options: { resources: true } as never } };
    expect((await runStack(store, input)).errors).toEqual([]);
    // A service class in the folder of its name.
    const services = store.list().filter((path) => /^services\/billing-api\/src\/([^/]+)\/\1\.service\.ts$/.test(path));
    expect(services.length).toBeGreaterThan(0);
    for (const path of services) {
      expect(store.read(path)).toContain('constructor(private readonly prisma: PrismaService) {}');
      expect(store.read(path)).toContain("import { PrismaService } from '../prisma.service';");
    }
  });

  it('merges dependencies and scripts key-level into package.json', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies['@prisma/client']).toBe('^7.8.0');
    expect(pkg.dependencies['@nestjs/core']).toBeDefined();
    // prisma.service imports pg; the accelerate extension is imported by nothing.
    expect(pkg.dependencies.pg).toBe('^8.23.0');
    expect(pkg.devDependencies['@types/pg']).toBe('^8.21.0');
    expect(pkg.dependencies['@prisma/extension-accelerate']).toBeUndefined();
    expect(pkg.scripts['prisma:generate']).toBe('prisma generate');
    expect(pkg.scripts['prisma:migrate']).toBeUndefined();
    expect(pkg.scripts.build).toBe('nest build');
  });

  it('copies the schema of the service database and names no migrations path', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData: withTable }));
    expect(result.errors).toEqual([]);
    const schema = store.read('services/billing-api/prisma/schema.prisma')!;
    expect(schema).toContain('model Record {');
    expect(schema).toBe(store.read('databases/billing-api/prisma/schema.prisma')!);
    expect(store.read('services/billing-api/prisma.config.ts')).not.toContain('migrations');
  });

  it('generates one client per database for a service the workflows connect to two', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData: withDatabase(withTable, 'svc-api', 'archive') }));
    expect(result.errors).toEqual([]);
    const root = 'services/billing-api';
    for (const database of ['archive', 'billing-api']) {
      expect(store.read(`${root}/prisma/${database}/schema.prisma`)).toBe(store.read(`databases/${database}/prisma/schema.prisma`)!);
    }
    expect(store.read(`${root}/prisma/schema.prisma`)).toBeNull();
    expect(store.read(`${root}/src/prisma.service.ts`)).toBeNull();

    const client = store.read(`${root}/src/billing-api.prisma.service.ts`)!;
    expect(client).toContain('export class BillingApiPrismaService extends PrismaClient');
    expect(client).toContain("from '../prisma/billing-api/generated/prisma/client'");
    expect(client).toContain('process.env.BILLING_API_DATABASE_URL');
    expect(store.read(`${root}/src/archive.prisma.service.ts`)).toContain('process.env.ARCHIVE_DATABASE_URL');

    const appModule = store.read(`${root}/src/app.module.ts`)!;
    expect(appModule).toContain("import { ArchivePrismaService } from './archive.prisma.service';");
    expect(appModule).toContain('BillingApiPrismaService');
    expect(store.read(`${root}/src/billing-api.service.ts`)).toContain('constructor() {}');
    expect(store.read(`${root}/prisma.config.ts`)).toContain('prisma/archive/schema.prisma');

    const pkg = JSON.parse(store.read(`${root}/package.json`)!);
    expect(pkg.scripts['prisma:generate']).toBe(
      'prisma generate --schema prisma/archive/schema.prisma && prisma generate --schema prisma/billing-api/schema.prisma',
    );
    expect(pkg.dependencies.pg).toBe('^8.23.0');
    const env = store.read(`${root}/.env-example`)!;
    expect(env).toContain('ARCHIVE_DATABASE_URL=\n');
    expect(env).toContain('BILLING_API_DATABASE_URL=\n');

    await runStack(store, stack({ specData: withDatabase(withTable, 'svc-api', 'archive') }));
    expect(store.read(`${root}/.env-example`)!.match(/ARCHIVE_DATABASE_URL=/g)).toHaveLength(1);
  });

  it('gives the service a client only for the databases genara/postgresql was chosen for', async () => {
    const specData = withDatabase(withTable, 'svc-api', 'archive');
    specData.plugins = [
      ...(specData.plugins ?? []),
      { id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { rules: {}, options: {} }, serviceIds: [], databaseIds: ['db-billing-api'] },
    ] as typeof specData.plugins;
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData }));
    expect(result.errors).toEqual([]);
    // One database left, so the single-client layout, not one folder per database.
    expect(store.read('services/billing-api/prisma/schema.prisma')).toBe(store.read('databases/billing-api/prisma/schema.prisma')!);
    expect(store.read('services/billing-api/prisma/archive/schema.prisma')).toBeNull();
  });

  it('writes a schema without models for a service without a database, and no migration job', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const schema = store.read('services/billing-api/prisma/schema.prisma')!;
    expect(schema).not.toContain('model ');
    expect(schema).toEndWith('//User Defined Code Section, You can edit this');
    expect(store.read('services/billing-api/.gitlab-ci.yml')).not.toContain(':test:migrations');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('keeps every owned file, injection and merge intact on a second render with no relevant change', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    await runStack(store, { ...stack(), specData: { ...MINI_SPEC, description: 'Updated.' } });

    expect(store.read('services/billing-api/prisma/schema.prisma')).not.toBeNull();
    expect(store.read('services/billing-api/prisma.config.ts')).not.toBeNull();
    expect(store.read('services/billing-api/src/prisma.service.ts')).not.toBeNull();

    const appModule = store.read('services/billing-api/src/app.module.ts')!;
    expect(appModule).toContain("import { PrismaService } from './prisma.service';");

    const serviceClass = store.read('services/billing-api/src/billing-api.service.ts')!;
    expect(serviceClass).toContain('constructor(private readonly prisma: PrismaService) {}');

    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies['@prisma/client']).toBe('^7.8.0');
  });
});

describe('genara/prisma with a service name nestjs writes in kebab case', () => {
  const songService = { ...withTable, services: { ...withTable.services, 'svc-api': { ...withTable.services['svc-api']!, name: 'Song Service' } } } as typeof MINI_SPEC;

  it('injects PrismaService into src/song-service.service.ts of services/Song Service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData: songService }));
    expect(result.errors).toEqual([]);
    const serviceClass = store.read('services/Song Service/src/song-service.service.ts')!;
    expect(serviceClass).toContain('constructor(private readonly prisma: PrismaService) {}');
    expect(serviceClass).toContain("import { PrismaService } from './prisma.service';");
  });
});
