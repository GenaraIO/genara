import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, withDatabase, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { COMPOSE_ROOT } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import prismaManifestJson from 'io.genara.prisma/plugin.json';
import prismaModule from 'io.genara.prisma/src/apply';
import postgresqlManifestJson from 'io.genara.postgresql/plugin.json';
import postgresqlModule from 'io.genara.postgresql/src/apply';
import sqliteFilesManifestJson from 'io.genara.sqlite/plugin.json';
import sqliteFilesModule from 'io.genara.sqlite/src/apply';
import mongodbManifestJson from 'io.genara.mongodb/plugin.json';
import mongodbModule from 'io.genara.mongodb/src/apply';
import mongooseManifestJson from 'io.genara.mongoose/plugin.json';
import mongooseModule from 'io.genara.mongoose/src/apply';

// A double for genara/monolith-sqlite, which left the catalog: compose-backend only reads that it is installed, for projects that still pin it.
const sqliteManifestJson = { manifestVersion: 2, id: 'genara/monolith-sqlite', version: '0.14.0', displayName: 'monolith-sqlite', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project' };
const sqliteModule = { apply: async () => {} };

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const now = '2026-01-01T00:00:00.000Z';
const FILE = `${COMPOSE_ROOT}/docker-compose.yaml`;
// Splits before each two-space-indented service key such as "  app:" on its own line.
const sections = (compose: string, name: string): string => compose.split(/\n(?= {2}[a-z-]+:\n)/).find((block) => block.trimStart().startsWith(`${name}:`)) ?? '';

type Persistence = 'postgres' | 'sqlite' | 'sqlite-files' | 'mongodb';
// The database plugin first, then the client in the app.
const PERSISTENCE = {
  postgres: [{ manifest: postgresqlManifestJson, module: postgresqlModule }, { manifest: prismaManifestJson, module: prismaModule }],
  sqlite: [{ manifest: sqliteManifestJson, module: sqliteModule }],
  'sqlite-files': [{ manifest: sqliteFilesManifestJson, module: sqliteFilesModule }],
  mongodb: [{ manifest: mongodbManifestJson, module: mongodbModule }, { manifest: mongooseManifestJson, module: mongooseModule }],
};

/** svc-api with a secret and a plaintext variable, and no internal edge: nothing is refused. */
function buildSpec(): ProjectSpecification {
  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
  specData.variables = {
    'var-1': { createdAt: now, updatedAt: now, id: 'var-1', name: 'apiToken', description: 'Token.', kind: 'secret', value: '' },
    'var-2': { createdAt: now, updatedAt: now, id: 'var-2', name: 'logLevel', description: 'Verbosity.', kind: 'plaintext', value: 'in$fo' },
  } as unknown as ProjectSpecification['variables'];
  specData.variableServiceAssociations = {
    'vsa-1': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-1' },
    'vsa-2': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-2' },
  } as unknown as ProjectSpecification['variableServiceAssociations'];
  return specData;
}

/** A second service next to svc-api; its own value for logLevel is the clash. */
function addService(specData: ProjectSpecification, overrideValue: string): ProjectSpecification {
  specData.services['svc-web'] = { createdAt: now, updatedAt: now, id: 'svc-web', name: 'web-frontend', description: 'Web.' } as unknown as ProjectSpecification['services'][string];
  specData.variableServiceAssociations['vsa-3'] = { createdAt: now, updatedAt: now, serviceId: 'svc-web', variableId: 'var-2', overrideValue } as unknown as ProjectSpecification['variableServiceAssociations'][string];
  return specData;
}

const buildStack = (specData: ProjectSpecification, persistence: Persistence[] = [], options: { acknowledge?: boolean; basePort?: number} = {}): StackInput => {
  const configOptions: Record<string, boolean | number> = {};
  if (options.acknowledge) configOptions.acknowledgeDowngrade = true;
  if (options.basePort !== undefined) configOptions.basePort = options.basePort;
  return {
    plugins: [
      // The whole project as one app: genara/nestjs with a group that holds every service.
      { manifest: load(nestManifestJson), module: nestModule },
      ...persistence.flatMap((kind) => PERSISTENCE[kind].map((entry) => ({ manifest: load(entry.manifest), module: entry.module }))),
      { manifest: load(manifestJson), module, ...(Object.keys(configOptions).length > 0 ? { config: { options: configOptions } } : {}) },
    ],
    services: [],
    spec: stubSpec(),
    specData: {
      ...specData,
      plugins: [...((specData as { plugins?: unknown[] }).plugins ?? []), { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: { groups: [{ name: 'app', serviceIds: Object.keys(specData.services ?? {}) }] }, rules: {} }, serviceIds: [] }],
    } as ProjectSpecification,
  };
};

async function render(specData: ProjectSpecification, persistence: Persistence[] = [], options: Parameters<typeof buildStack>[2] = {}): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData, persistence, options));
  expect(result.errors).toEqual([]);
  return store;
}

const dockerAvailable = (): boolean => Bun.spawnSync(['docker', 'compose', 'version'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

/** Runs the real `docker compose config` over the generated files. */
function composeConfig(store: MemoryStore): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'compose-monolith-'));
  try {
    for (const path of store.list().filter((file) => file.startsWith(`${COMPOSE_ROOT}/`))) {
      const target = join(root, path.slice(COMPOSE_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    // Every variable is referenced as ${NAME:?...}, so the example file has to fill them.
    // Matches an empty value at the end of a line, so "KEY=" becomes "KEY=x".
    writeFileSync(join(root, '.env'), store.read(`${COMPOSE_ROOT}/.env.example`)!.replace(/=$/gm, '=x'));
    const result = Bun.spawnSync(['docker', 'compose', 'config'], { cwd: root, stderr: 'pipe', stdout: 'pipe' });
    return { ok: result.exitCode === 0, out: `${result.stdout.toString()}\n${result.stderr.toString()}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('io.genara.docker-compose with a group of every service', () => {
  it('exports ONE app service and nothing else without a persistence plugin', async () => {
    const store = await render(buildSpec());
    const compose = store.read(FILE)!;
    // Service keys: two-space-indented lowercase names with a trailing colon, one per line.
    expect(compose.match(/^ {2}[a-z-]+:$/gm)?.filter((line) => ['  app:', '  postgres:', '  mongo:'].includes(line))).toEqual(['  app:']);
    expect(sections(compose, 'app')).toContain('    build:\n      context: ../../services/app\n');
    expect(compose).toContain('      - "127.0.0.1:3000:3000"');
    expect(compose).toContain('      HOST: "0.0.0.0"');
    expect(compose).toContain('      LOG_LEVEL: "in$$fo"');
    expect(compose).toContain('      API_TOKEN: ${API_TOKEN:?set API_TOKEN in .env}');
    expect(compose).not.toContain('depends_on');
    expect(compose).toContain('networks:\n  {}');
    expect(compose).not.toContain('volumes:');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).toContain('API_TOKEN=\n');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('ONE `app` service built from the `Dockerfile` in `services/app`');
  });

  it('takes the published port from basePort', async () => {
    const store = await render(buildSpec(), [], { basePort: 4100 });
    expect(store.read(FILE)).toContain('      - "127.0.0.1:4100:4100"');
    expect(store.read(FILE)).toContain('      PORT: "4100"');
  });

  it('gives io.genara.postgresql one postgres service with a volume, one database per spec database and a migrate step', async () => {
    const spec = withDatabase(withDatabase(buildSpec(), 'svc-api', 'billing-api', 'read'), 'svc-api', 'order-db');
    const store = await render(spec, ['postgres']);
    const compose = store.read(FILE)!;
    const postgres = sections(compose, 'postgres');
    expect(postgres).toContain('image: postgres:16');
    expect(postgres).toContain('postgres-data:/var/lib/postgresql/data');
    expect(postgres).toContain('pg_isready -U app');
    expect(postgres).toContain('target: /docker-entrypoint-initdb.d/10-databases.sql');
    expect(compose).toContain('    content: |\n      CREATE DATABASE "billing-api";\n      CREATE DATABASE "order-db";\n');
    expect(compose).toContain('volumes:\n  postgres-data:');

    const app = sections(compose, 'app');
    expect(app).toContain('      BILLING_API_DATABASE_URL: "postgresql://app:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}@postgres:5432/billing-api"');
    expect(app).toContain('      ORDER_DB_DATABASE_URL: "postgresql://app:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}@postgres:5432/order-db"');
    expect(app).toContain('      migrate-billing-api:\n        condition: service_completed_successfully');
    expect(app).toContain('      migrate-order-db:\n        condition: service_completed_successfully');
    expect(app).toContain('      postgres:\n        condition: service_healthy');

    // One Prisma deploy per database, built from its folder in databases/.
    for (const name of ['billing-api', 'order-db']) {
      const migrate = sections(compose, `migrate-${name}`);
      expect(migrate).toContain(`      context: ../../databases/${name}\n      dockerfile_inline: |`);
      expect(migrate).toContain('        COPY migrations ./migrations');
      expect(migrate).toContain('      DATABASE_URL: "postgresql://app:');
      expect(migrate).not.toContain('target: build');
      expect(migrate).toContain('      postgres:\n        condition: service_healthy');
    }
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).toContain('POSTGRES_PASSWORD=\n');
    // A read arrow cannot be enforced with one login, and the README says so.
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('| Relational database | `capability:database` | **degraded** |');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('databases/<name>/migrations/0_init');
  });

  it('builds the psql step of io.genara.postgresql from its folder when the option migrations of io.genara.prisma is off', async () => {
    const stack = buildStack(withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['postgres']);
    const off = { options: { migrations: false } as never };
    stack.plugins = stack.plugins.map((plugin) => (plugin.manifest.id === 'genara/prisma' ? { ...plugin, config: off } : plugin));
    stack.specData = { ...stack.specData, plugins: [...((stack.specData as { plugins?: unknown[] }).plugins ?? []), { id: 'genara/prisma', version: '4.18.0', enabled: true, configuration: { ...off, rules: {} }, serviceIds: [] }] } as ProjectSpecification;
    const store = new MemoryStore();
    expect((await runStack(store, stack)).errors).toEqual([]);
    const migrate = sections(store.read(FILE)!, 'migrate-billing-api');
    expect(migrate).toContain('      context: ../../databases/billing-api\n      dockerfile: Dockerfile.migrate');
    expect(migrate).toContain('      BILLING_API_DATABASE_URL: "postgresql://app:');
  });

  it('keeps a database of another kind out of postgres, which has no engine to tell it apart by', async () => {
    const specData = withDatabase(buildSpec(), 'svc-api', 'billing-api');
    specData.databases = {
      ...specData.databases,
      'kv-1': { createdAt: now, updatedAt: now, name: 'session-cache', kind: 'keyvalue' },
    } as unknown as ProjectSpecification['databases'];
    const compose = (await render(specData, ['postgres'])).read(FILE)!;
    expect(compose).toContain('      CREATE DATABASE "billing-api";\n');
    expect(compose).not.toContain('session-cache');
  });

  it('gives monolith-sqlite a volume at /app/data and no database container', async () => {
    const store = await render(withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['sqlite']);
    const compose = store.read(FILE)!;
    expect(sections(compose, 'app')).toContain('      - app-data:/app/data');
    expect(sections(compose, 'app')).not.toContain('DATABASE_URL');
    expect(sections(compose, 'app')).toContain('      migrate-billing-api:\n        condition: service_completed_successfully');
    expect(sections(compose, 'migrate-billing-api')).toContain('      dockerfile: prisma/billing-api/Dockerfile.migrate');
    expect(sections(compose, 'migrate-billing-api')).toContain('      - app-data:/app/data');
    expect(compose).toContain('volumes:\n  app-data:');
    expect(compose).not.toContain('postgres');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).not.toContain('PASSWORD');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`file:./data/<name>.db`');
  });

  it('gives genara/sqlite one volume and one migrate block per file, from the groups of the plugin', async () => {
    let specData = withDatabase(buildSpec(), 'svc-api', 'billing-api');
    specData = withDatabase(specData, 'svc-api', 'audit');
    const store = await render(specData, ['sqlite-files']);
    const compose = store.read(FILE)!;
    for (const file of ['audit', 'billing-api']) {
      expect(sections(compose, `migrate-${file}`)).toContain(`      dockerfile: databases/${file}/Dockerfile.migrate`);
      expect(sections(compose, `migrate-${file}`)).toContain('      context: ../..');
      expect(sections(compose, `migrate-${file}`)).toContain('      - app-data:/data');
      expect(sections(compose, 'app')).toContain(`      migrate-${file}:\n        condition: service_completed_successfully`);
    }
    expect(sections(compose, 'app')).toContain('      BILLING_API_DATABASE_URL: "file:/app/data/billing-api.db"');
    expect(sections(compose, 'app')).toContain('      AUDIT_DATABASE_URL: "file:/app/data/audit.db"');
    expect(sections(compose, 'app')).toContain('      - app-data:/app/data');
    expect(compose).toContain('volumes:\n  app-data:');
    expect(compose).not.toContain('postgres');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`billing-api.db` holds billing-api');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('SQLite files in a named volume, no database server.');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).not.toContain('One server container per engine');
    expect(store.read('databases/billing-api/Dockerfile.migrate')).toContain('databases/billing-api/migrate.sh');
  });

  it('names the file of a group, with every database of it, and migrates once', async () => {
    let specData = withDatabase(buildSpec(), 'svc-api', 'billing-api');
    specData = withDatabase(specData, 'svc-api', 'audit');
    const ids = Object.keys(specData.databases ?? {});
    const store = new MemoryStore();
    const stack = buildStack(specData, ['sqlite-files']);
    const reference = { id: 'genara/sqlite', version: '0.1.0', enabled: true, configuration: { options: { groups: [{ name: 'main', databaseIds: ids }] }, rules: {} }, serviceIds: [] };
    stack.specData = { ...stack.specData, plugins: [...((stack.specData as { plugins?: unknown[] }).plugins ?? []), reference] } as ProjectSpecification;
    expect((await runStack(store, stack)).errors).toEqual([]);
    const compose = store.read(FILE)!;
    expect(sections(compose, 'migrate-main')).toContain('      dockerfile: databases/main/Dockerfile.migrate');
    expect(compose).not.toContain('migrate-audit');
    expect(sections(compose, 'app')).toContain('      MAIN_DATABASE_URL: "file:/app/data/main.db"');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`main.db` holds audit, billing-api');
  });

  it('creates one database and one URL per group of io.genara.postgresql', async () => {
    const spec = withDatabase(withDatabase(buildSpec(), 'svc-api', 'billing-api', 'read'), 'svc-api', 'order-db');
    spec.plugins = [{ id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'shop', databaseIds: ['db-billing-api', 'db-order-db'] }] }, rules: {} }, serviceIds: [] }] as never;
    const compose = (await render(spec, ['postgres'])).read(FILE)!;
    expect(compose).toContain('    content: |\n      CREATE DATABASE "shop";\n');
    expect(sections(compose, 'app')).toContain('      SHOP_DATABASE_URL: "postgresql://app:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}@postgres:5432/shop"');
    expect(sections(compose, 'migrate-shop')).toContain('      context: ../../databases/shop');
    expect(compose).not.toContain('order-db');
  });

  it('gives io.genara.mongodb one mongo service with a volume and a migrate step', async () => {
    const store = await render(withDatabase(buildSpec(), 'svc-api', 'events', 'readwrite', 'mongodb'), ['mongodb']);
    const compose = store.read(FILE)!;
    const mongo = sections(compose, 'mongo');
    expect(mongo).toContain('image: mongo:8.0');
    expect(mongo).toContain('mongo-data:/data/db');
    expect(mongo).toContain('MONGO_INITDB_ROOT_PASSWORD: ${MONGO_PASSWORD:?set MONGO_PASSWORD in .env}');
    expect(sections(compose, 'app')).toContain('      MONGODB_URI: "mongodb://app:${MONGO_PASSWORD:?set MONGO_PASSWORD in .env}@mongo:27017/events?authSource=admin"');
    expect(sections(compose, 'app')).toContain('      mongo:\n        condition: service_healthy');
    expect(sections(compose, 'migrate-events')).toContain('      dockerfile: databases/events/Dockerfile.migrate');
    expect(sections(compose, 'migrate-events')).toContain('      EVENTS_DATABASE_URL: "mongodb://app:');
    expect(compose).not.toContain('CREATE DATABASE');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).toContain('MONGO_PASSWORD=\n');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`databases/<name>/migrate.mjs`');
  });

  it('ignores a database whose engine has no persistence plugin installed', async () => {
    const store = await render(withDatabase(buildSpec(), 'svc-api', 'events', 'readwrite', 'mongodb'), ['postgres']);
    expect(store.read(FILE)).not.toContain('mongo');
    expect(store.read(FILE)).not.toContain('postgres:16');
  });

  it('serves a project with PostgreSQL and MongoDB side by side', async () => {
    const spec = withDatabase(withDatabase(buildSpec(), 'svc-api', 'billing-api'), 'svc-api', 'events', 'readwrite', 'mongodb');
    const store = await render(spec, ['postgres', 'mongodb']);
    const app = sections(store.read(FILE)!, 'app');
    expect(app.indexOf('      migrate-billing-api:')).toBeLessThan(app.indexOf('      migrate-events:'));
    expect(app).toContain('      - app-to-mongo\n      - app-to-postgres');
    expect(store.read(FILE)).toContain('volumes:\n  mongo-data:\n  postgres-data:');
  });

  it('has no internal edge to refuse: the calls between the services of the one app are one process', async () => {
    const spec = addService(buildSpec(), 'warn');
    spec.endpoints['e-web'] = { createdAt: now, updatedAt: now, id: 'e-web', name: 'index', method: 'GET', path: '/', serviceId: 'svc-web' } as unknown as ProjectSpecification['endpoints'][string];
    spec.accessControlAllowList = {
      'acl-1': { createdAt: now, updatedAt: now, endpointId: 'e-2', actorType: 'SERVICE', actorRef: 'svc-web', allowed: true },
    } as unknown as ProjectSpecification['accessControlAllowList'];
    spec.variableServiceAssociations['vsa-3'] = { ...spec.variableServiceAssociations['vsa-3']!, overrideValue: 'in$fo' };

    const store = new MemoryStore();
    const result = await runStack(store, buildStack(spec));
    expect(result.errors).toEqual([]);
    expect(store.read(FILE)).not.toBeNull();
  });

  it('stops when two services give one variable different values', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, buildStack(addService(buildSpec(), 'warn')));
    expect(result.errors.join('\n')).toContain('variable LOG_LEVEL has different values for billing-api and web-frontend');
    expect(store.read(FILE)).toBeNull();
  });

  it('merges the variables of several services into the one environment', async () => {
    const spec = addService(buildSpec(), 'in$fo');
    spec.variableServiceAssociations['vsa-3'] = { ...spec.variableServiceAssociations['vsa-3']!, overrideValue: 'in$fo' };
    spec.variables['var-3'] = { createdAt: now, updatedAt: now, id: 'var-3', name: 'region', description: 'Region.', kind: 'plaintext', value: 'eu' } as unknown as ProjectSpecification['variables'][string];
    spec.variableServiceAssociations['vsa-4'] = { createdAt: now, updatedAt: now, serviceId: 'svc-web', variableId: 'var-3' } as unknown as ProjectSpecification['variableServiceAssociations'][string];
    const store = await render(spec);
    expect(store.read(FILE)).toContain('      LOG_LEVEL: "in$$fo"\n      REGION: "eu"');
    // Counts occurrences of the variable name anywhere in the file.
    expect(store.read(FILE)!.match(/LOG_LEVEL/g)).toHaveLength(1);
    // The port is the first workload's, not one per service.
    // Counts the loopback publish address; a literal dotted IP.
    expect(store.read(FILE)!.match(/127\.0\.0\.1/g)).toHaveLength(1);
  });

  it('is deterministic and idempotent over its own output', async () => {
    await assertDeterministic(buildStack(withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['postgres']));
    await assertDeterministic(buildStack(withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['sqlite']));
    await assertDeterministic(buildStack(withDatabase(buildSpec(), 'svc-api', 'events', 'readwrite', 'mongodb'), ['mongodb']));
  });

  it('exports nothing for a project without services', async () => {
    const store = await render({ ...buildSpec(), services: {}, endpoints: {} } as ProjectSpecification);
    expect(store.read(FILE)).toBeNull();
  });

  it('pulls nothing in as a hard dependency', () => {
    const manifest = load(manifestJson);
    expect(Object.keys(manifest.dependencies)).toEqual([]);
    expect(Object.keys(manifest.extends)).toEqual(expect.arrayContaining(['genara/nestjs', 'genara/postgresql', 'genara/monolith-sqlite', 'genara/sqlite', 'genara/mongodb']));
  });

  it.skipIf(!dockerAvailable())('docker compose config accepts every variant', async () => {
    const variants: [ProjectSpecification, Persistence[]][] = [
      [buildSpec(), []],
      [withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['postgres']],
      [withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['sqlite']],
      [withDatabase(buildSpec(), 'svc-api', 'billing-api'), ['sqlite-files']],
      [withDatabase(withDatabase(buildSpec(), 'svc-api', 'billing-api'), 'svc-api', 'events', 'readwrite', 'mongodb'), ['postgres', 'mongodb']],
    ];
    for (const [spec, persistence] of variants) {
      const result = composeConfig(await render(spec, persistence));
      expect({ persistence, ok: result.ok, out: result.ok ? '' : result.out }).toEqual({ persistence, ok: true, out: '' });
    }
  });
});

describe('io.genara.docker-compose without io.genara.nestjs-monolith', () => {
  /** SHA-256 of the three files for this stack, since Prisma deploys the SQL of io.genara.postgresql; any change to the microservice output moves them. */
  const GOLDEN: Record<string, string> = {
    'docker-compose.yaml': 'f5d9ad0582c274616a861918ff663f07fc28c4d535649aadce6b1840bba441b4',
    '.env.example': '03c7b058600b7737a5752b48b8b36f493669d03f4e444357901e1876b8324ab2',
    'README.md': '24717b7ea9cffcb702ed2b8c489245ff579ebec6344392528a80129ca18ca6e1',
  };

  it('writes the microservice output byte for byte as before', async () => {
    const specData = withDatabase(buildSpec(), 'svc-api', 'billing-api');
    const store = new MemoryStore();
    const result = await runStack(store, {
      plugins: [
        { manifest: load(nestManifestJson), module: nestModule },
        { manifest: load(postgresqlManifestJson), module: postgresqlModule },
        { manifest: load(prismaManifestJson), module: prismaModule },
        { manifest: load(manifestJson), module },
      ],
      services: [{ id: 'svc-api' }],
      spec: stubSpec(),
      specData,
    });
    expect(result.errors).toEqual([]);
    for (const [file, hash] of Object.entries(GOLDEN)) {
      expect({ file, hash: new Bun.CryptoHasher('sha256').update(store.read(`${COMPOSE_ROOT}/${file}`)!).digest('hex') }).toEqual({ file, hash });
    }
  });
});
