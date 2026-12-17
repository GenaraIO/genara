import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
  withDatabase,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { COMPOSE_ROOT } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import prismaManifestJson from 'io.genara.prisma/plugin.json';
import prismaModule from 'io.genara.prisma/src/apply';
import postgresqlManifestJson from 'io.genara.postgresql/plugin.json';
import postgresqlModule from 'io.genara.postgresql/src/apply';
import mongodbManifestJson from 'io.genara.mongodb/plugin.json';
import mongodbModule from 'io.genara.mongodb/src/apply';
import sqliteManifestJson from 'io.genara.sqlite/plugin.json';
import sqliteModule from 'io.genara.sqlite/src/apply';

// A leading caret of a version range: ^0.5.0 keeps 0.5.0.
// The first x.y.z in a range such as "^0.5.0" or ">=0.5.0 <0.7.0": the lowest version the range accepts.

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
const now = '2026-01-01T00:00:00.000Z';

/** No internal edges: nothing declares mutual TLS, so nothing is refused. */
function standaloneSpec(): ProjectSpecification {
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

/** An internal edge, which implies mutual TLS and workload identity — neither exists in compose. */
function edgeSpec(): ProjectSpecification {
  const specData = standaloneSpec();
  specData.services['svc-web'] = {
    createdAt: now,
    updatedAt: now,
    id: 'svc-web',
    name: 'web-frontend',
    description: 'The browser-facing entry point.',
  } as unknown as ProjectSpecification['services'][string];
  specData.endpoints['e-web'] = {
    createdAt: now,
    updatedAt: now,
    id: 'e-web',
    name: 'index',
    method: 'GET',
    path: '/',
    serviceId: 'svc-web',
  } as unknown as ProjectSpecification['endpoints'][string];
  specData.accessControlAllowList = {
    'acl-1': {
      createdAt: now,
      updatedAt: now,
      endpointId: 'e-2',
      actorType: 'SERVICE',
      actorRef: 'svc-web',
      allowed: true,
    },
  } as unknown as ProjectSpecification['accessControlAllowList'];
  return specData;
}

const stack = (
  options: {
    specData?: ProjectSpecification;
    acknowledge?: boolean;
    prisma?: boolean;
    migrations?: boolean;
    alembic?: boolean;
    goose?: boolean;
    sqlite?: boolean;
    services?: { id: string }[];
    basePort?: number;
  } = {},
): StackInput => {
  const plugins: StackInput['plugins'] = [
    { manifest: load(nestManifestJson), module: nestModule },
  ];
  const databases = [
    { manifest: load(postgresqlManifestJson), module: postgresqlModule },
    { manifest: load(mongodbManifestJson), module: mongodbModule },
  ];
  if (options.prisma) {
    plugins.push(...databases);
    plugins.push({ manifest: load(prismaManifestJson), module: prismaModule, config: { options: { migrations: options.migrations === true } as never } });
  }
  if (options.alembic) {
    plugins.push(databases[0]!);
    // A double for io.genara.alembic (not in this repository): compose-backend only reads which databases got an alembic.ini.
    plugins.push({
      manifest: load({ manifestVersion: 2, id: 'genara/alembic', version: '0.11.0', displayName: 'alembic', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', ownedPaths: ['databases/*/alembic.ini'] }),
      module: { apply: async (ctx) => ctx.workspace.write('databases/billing-api/alembic.ini', '[alembic]\n') },
    });
  }
  if (options.sqlite) plugins.push({ manifest: load(sqliteManifestJson), module: sqliteModule });
  if (options.goose) {
    plugins.push(databases[0]!);
    // A double for io.genara.goose: compose-backend only reads which units got a goose Dockerfile.migrate.
    plugins.push({
      manifest: load({ manifestVersion: 2, id: 'genara/goose', version: '0.2.0', displayName: 'goose', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', ownedPaths: ['databases/*/Dockerfile.migrate'] }),
      module: { apply: async (ctx) => ctx.workspace.write('databases/billing-api/Dockerfile.migrate', 'FROM scratch\n') },
    });
  }
  const configOptions: Record<string, boolean | number> = {};
  if (options.acknowledge) configOptions.acknowledgeDowngrade = true;
  if (options.basePort !== undefined) configOptions.basePort = options.basePort;
  plugins.push({
    manifest,
    module,
    ...(Object.keys(configOptions).length > 0 ? { config: { options: configOptions } } : {}),
  });

  return {
    plugins,
    services: options.services ?? [{ id: 'svc-api' }],
    spec: stubSpec(),
    specData: withPrismaRef(options.specData ?? (options.prisma || options.alembic || options.goose || options.sqlite ? withTable(standaloneSpec()) : standaloneSpec()), options),
  };
};

// io.genara.postgresql reads the option migrations of io.genara.prisma from the specification, as the kernel would.
const withPrismaRef = (specData: ProjectSpecification, options: { prisma?: boolean; migrations?: boolean }): ProjectSpecification =>
  options.prisma ? { ...specData, plugins: [...((specData as { plugins?: unknown[] }).plugins ?? []), { id: 'genara/prisma', version: '4.18.0', enabled: true, configuration: { options: { migrations: options.migrations === true }, rules: {} }, serviceIds: [] }] } as ProjectSpecification : specData;

/** A database comes from a workflow arrow: svc-api reaches one. */
const withTable = (specData: ProjectSpecification): ProjectSpecification => withDatabase(specData, 'svc-api', 'billing-api');

const dockerAvailable = (): boolean =>
  Bun.spawnSync(['docker', 'compose', 'version'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

/** Runs the real `docker compose config` over the generated file. */
function composeConfig(store: MemoryStore): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'compose-backend-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${COMPOSE_ROOT}/`)) continue;
      const target = join(root, path.slice(COMPOSE_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    // The example file supplies the required variables; the compose file references each as
    // ${NAME:?...}, so a missing one is an error rather than an empty string.
    writeFileSync(join(root, '.env'), store.read(`${COMPOSE_ROOT}/.env.example`)!.replace(/=$/gm, '=x'));

    const result = Bun.spawnSync(['docker', 'compose', 'config'], {
      cwd: root,
      stderr: 'pipe',
      stdout: 'pipe',
    });
    return { ok: result.exitCode === 0, out: `${result.stdout.toString()}\n${result.stderr.toString()}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/docker-compose', () => {
  /** The acceptance criterion, and the test the concept demands: the refusal, not a warning. */
  it('REFUSES the export when the spec declares mutual TLS it cannot deliver', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, {
      ...stack({ specData: edgeSpec(), services: [{ id: 'svc-api' }, { id: 'svc-web' }] }),
    });

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.join('\n')).toContain('Mutual TLS between services');
    expect(result.errors.join('\n')).toContain('Workload identity');
    // And nothing was written: a refusal that still leaves a compose file is not a refusal.
    expect(store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)).toBeNull();
  });

  it('exports when the downgrade is acknowledged, and documents it in the output', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, {
      ...stack({
        specData: edgeSpec(),
        acknowledge: true,
        services: [{ id: 'svc-api' }, { id: 'svc-web' }],
      }),
    });
    expect(result.errors).toEqual([]);

    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('READ THIS FIRST');
    expect(compose).toContain('Mutual TLS between services (degraded)');

    const readme = store.read(`${COMPOSE_ROOT}/README.md`)!;
    expect(readme).toContain('EXPORTED ANYWAY');
  });

  it('writes a plaintext variable as a literal with the dollar escaped, a secret as a required reference', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain('      LOG_LEVEL: "in$$fo"');
    expect(compose).toContain('API_TOKEN: ${API_TOKEN:?set API_TOKEN in .env}');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).not.toContain('LOG_LEVEL');
  });

  it('exports without acknowledgement when nothing is refused', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);
    expect(store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)).toContain('billing-api:');
  });

  /** One shared network would let everything reach everything — the difference nobody notices. */
  it('uses one network per allowed edge, not one shared network', async () => {
    const store = new MemoryStore();
    await runStack(store, {
      ...stack({
        specData: edgeSpec(),
        acknowledge: true,
        services: [{ id: 'svc-api' }, { id: 'svc-web' }],
      }),
    });
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('web-frontend-to-billing-api:');
    expect(compose).not.toContain('default:');
  });

  it('says http, not https, on the internal URLs it derives', async () => {
    const store = new MemoryStore();
    await runStack(store, {
      ...stack({
        specData: edgeSpec(),
        acknowledge: true,
        services: [{ id: 'svc-api' }, { id: 'svc-web' }],
      }),
    });
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    // No workload identity means no certificate to present. The URL states it rather than implying
    // a security property the backend does not have.
    expect(compose).toContain('BILLING_API_URL: "http://billing-api:3000"');
    expect(compose).not.toContain('https://billing-api');
  });

  it('marks secret delivery degraded and names every variable without a value', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('| Secret delivery |');
    const env = store.read(`${COMPOSE_ROOT}/.env.example`)!;
    expect(env).toContain('API_TOKEN=\n');
    expect(env).toContain('DEGRADED form of secret delivery');
    // A missing variable stops the stack by name instead of becoming an empty string.
    expect(store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)).toContain('${API_TOKEN:?set API_TOKEN in .env}');
  });

  it('gives a database service a container and a named volume', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true }));
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain('billing-api-db:');
    expect(compose).toContain('image: postgres:16');
    expect(compose).toContain('billing-api-data:/var/lib/postgresql/data');
    expect(compose).toContain('volumes:\n  billing-api-data:');
  });

  it('runs the migrate image of a database before the services that use it start', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ prisma: true, migrations: true }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain(
      [
        '  billing-api-migrate:',
        '    build:',
        '      context: ../../databases/billing-api',
        '      dockerfile_inline: |',
      ].join('\n'),
    );
    expect(compose).toContain('      test: ["CMD-SHELL", "pg_isready -U billing-api -d billing-api"]');
    expect(compose).toContain('    depends_on:\n      billing-api-db:\n        condition: service_healthy');
    expect(compose).toContain('    depends_on:\n      billing-api-migrate:\n        condition: service_completed_successfully');
    expect(compose.split('DATABASE_URL: "postgresql://billing-api:${BILLING_API_DB_PASSWORD:?set it in .env}@billing-api-db:5432/billing-api"').length - 1).toBe(2);
    expect(compose).toContain('        CMD ["node_modules/.bin/prisma", "migrate", "deploy"]');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('installs its own tools inside the container');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('runs `prisma migrate deploy` over `databases/<name>/migrations`');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).not.toContain('migrate:init');
  });

  it('runs alembic upgrade head for a database io.genara.alembic migrates', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ alembic: true }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  billing-api-migrate:\n    build:\n      context: ../../databases/billing-api');
    expect(compose).toContain('  billing-api-migrate:\n    build:\n      context: ../../databases/billing-api\n      dockerfile: Dockerfile.migrate\n    restart: "no"\n    user: "1000:1000"');
    expect(compose).not.toContain('prisma');
    expect(compose).toContain('    depends_on:\n      billing-api-migrate:\n        condition: service_completed_successfully');
    const readme = store.read(`${COMPOSE_ROOT}/README.md`)!;
    expect(readme).toContain('alembic revision --autogenerate -m init');
    expect(readme).not.toContain('bun run migrate:init');
    if (dockerAvailable()) expect(composeConfig(store).ok).toBe(true);
  });

  it('builds the migrate step from the unit\'s Dockerfile.migrate for a database io.genara.goose migrates', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ goose: true }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  billing-api-migrate:\n    build:\n      context: ../../databases/billing-api\n      dockerfile: Dockerfile.migrate\n    restart: "no"\n    read_only: true');
    expect(compose).toContain('      PGSSLMODE: "disable"');
    expect(compose).toContain('      test: ["CMD-SHELL", "pg_isready -U billing-api -d billing-api"]');
    expect(compose).toContain('    depends_on:\n      billing-api-migrate:\n        condition: service_completed_successfully');
    expect(compose).not.toContain('prisma');
    const readme = store.read(`${COMPOSE_ROOT}/README.md`)!;
    expect(readme).toContain('runs `goose up` over `databases/<name>/migrations`');
    expect(readme).not.toContain('bun run migrate:init');
    if (dockerAvailable()) expect(composeConfig(store).ok).toBe(true);
  });

  it('runs a MongoDB database with its own migrate script and hands the service MONGODB_URI', async () => {
    const specData = withDatabase(withTable(standaloneSpec()), 'svc-api', 'feeds', 'readwrite', 'mongodb');
    const store = new MemoryStore();
    expect((await runStack(store, stack({ prisma: true, migrations: true, specData }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain('  feeds-db:\n    image: mongo:8.0');
    expect(compose).toContain('      MONGO_INITDB_ROOT_PASSWORD: ${FEEDS_DB_PASSWORD:?set FEEDS_DB_PASSWORD in .env}');
    expect(compose).toContain('      - feeds-data:/data/db');
    expect(compose).toContain(`["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]`);
    expect(compose).toContain('        CMD ["node", "migrate.mjs"]');
    const url = 'mongodb://feeds:${FEEDS_DB_PASSWORD:?set it in .env}@feeds-db:27017/feeds?authSource=admin';
    expect(compose).toContain(`      MONGODB_URI: "${url}"`);
    expect(compose).toContain('      DATABASE_URL: "postgresql://billing-api:');
    expect(compose).toContain('      feeds-migrate:\n        condition: service_completed_successfully');
    const readme = store.read(`${COMPOSE_ROOT}/README.md`)!;
    expect(readme).toContain('A MongoDB database runs `databases/<name>/migrate.mjs`');
    expect(readme).toContain('A PostgreSQL database runs `prisma migrate deploy`');
    expect(composeConfig(store).ok).toBe(true);
  });

  it('gives several MongoDB databases one key each and names no Prisma steps without PostgreSQL', async () => {
    const specData = withDatabase(withDatabase(standaloneSpec(), 'svc-api', 'feeds', 'readwrite', 'mongodb'), 'svc-api', 'log-db', 'read', 'mongodb');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, specData }));
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('      FEEDS_MONGODB_URI: "mongodb://feeds:');
    expect(compose).toContain('      LOG_DB_MONGODB_URI: "mongodb://log-db:');
    expect(compose).not.toContain('DATABASE_URL');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).not.toContain('prisma migrate deploy');
  });

  it('builds the psql step of io.genara.postgresql from its folder when the option migrations of io.genara.prisma is off', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ prisma: true }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  billing-api-migrate:\n    build:\n      context: ../../databases/billing-api\n      dockerfile: Dockerfile.migrate\n    restart: "no"\n    read_only: true');
    expect(compose).toContain('      BILLING_API_DATABASE_URL: "postgresql://billing-api:');
    expect(compose).not.toContain('prisma');
    const readme = store.read(`${COMPOSE_ROOT}/README.md`)!;
    expect(readme).toContain('applies `databases/<name>/migrations` with psql');
    expect(readme).not.toContain('prisma migrate deploy');
    if (dockerAvailable()) expect(composeConfig(store).ok).toBe(true);
  });

  it('runs a group of io.genara.postgresql or io.genara.mongodb as one container with one URL', async () => {
    const base = withDatabase(withDatabase(withDatabase(withDatabase(standaloneSpec(), 'svc-api', 'orders'), 'svc-api', 'users', 'read'), 'svc-api', 'feeds', 'readwrite', 'mongodb'), 'svc-api', 'log-db', 'read', 'mongodb');
    const logs = Object.values(base.collections ?? {}).find((collection) => collection.databaseId === 'db-log-db')!;
    logs.name = 'entries';
    const groups = (id: string, name: string, databaseIds: string[]) => ({ id, version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name, databaseIds }] }, rules: {} }, serviceIds: [] });
    const specData = { ...base, plugins: [...(base.plugins ?? []), groups('genara/postgresql', 'shop', ['db-orders', 'db-users']), groups('genara/mongodb', 'docs', ['db-feeds', 'db-log-db'])] } as ProjectSpecification;
    const store = new MemoryStore();
    expect((await runStack(store, stack({ prisma: true, specData }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  shop-db:\n    image: postgres:16');
    expect(compose).toContain('  docs-db:\n    image: mongo:8.0');
    expect(compose).not.toContain('orders-db');
    expect(compose).not.toContain('feeds-db');
    expect(compose).toContain('      DATABASE_URL: "postgresql://shop:${SHOP_DB_PASSWORD:?set it in .env}@shop-db:5432/shop"');
    expect(compose).toContain('      MONGODB_URI: "mongodb://docs:');
    expect(compose).toContain('  shop-migrate:\n    build:\n      context: ../../databases/shop\n      dockerfile: Dockerfile.migrate');
    expect(compose).toContain('      docs-migrate:\n        condition: service_completed_successfully');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).toContain('SHOP_DB_PASSWORD=');
    if (dockerAvailable()) expect(composeConfig(store).ok).toBe(true);
  });

  it('gives a group of genara/nestjs the named URL even for one database, as io.genara.prisma reads it', async () => {
    const base = withTable(edgeSpec());
    const nest = { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: { groups: [{ name: 'core', serviceIds: ['svc-api'] }] }, rules: {} }, serviceIds: [] };
    const store = new MemoryStore();
    const input = stack({ prisma: true, acknowledge: true, services: [{ id: 'svc-api' }, { id: 'svc-web' }], specData: { ...base, plugins: [...(base.plugins ?? []), nest] } as ProjectSpecification });
    expect((await runStack(store, input)).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  core:\n');
    expect(compose).toContain('      BILLING_API_DATABASE_URL: "postgresql://billing-api:');
    // A plain DATABASE_URL key in an environment block (six spaces deep); the named keys do not match.
    expect(compose).not.toMatch(/^ {6}DATABASE_URL:/m);
  });

  it('keeps a database io.genara.alembic migrates out of its group', async () => {
    const base = withDatabase(withTable(standaloneSpec()), 'svc-api', 'orders');
    const scope = { id: 'genara/alembic', version: '0.10.0', enabled: true, configuration: {}, databaseIds: ['db-billing-api'] };
    const group = { id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'shop', databaseIds: ['db-orders', 'db-billing-api'] }] }, rules: {} }, serviceIds: [] };
    const store = new MemoryStore();
    expect((await runStack(store, stack({ alembic: true, specData: { ...base, plugins: [...(base.plugins ?? []), group, scope] } as ProjectSpecification }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose).toContain('  billing-api-db:');
    expect(compose).toContain('  shop-db:');
    expect(compose).toContain('      BILLING_API_DATABASE_URL: "postgresql://billing-api:');
    expect(compose).toContain('      SHOP_DATABASE_URL: "postgresql://shop:');
  });

  it('applies the closest available security baseline and says nothing enforces it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain('user: "1000:1000"');
    expect(compose).toContain('cap_drop: ["ALL"]');
    expect(compose).toContain('read_only: true');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('Enforced by nothing');
  });

  it('gives a shared database one container and says that a read-only arrow is not enforced', async () => {
    const specData = withDatabase(withDatabase(edgeSpec(), 'svc-api', 'shop'), 'svc-web', 'shop', 'read');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ prisma: true, acknowledge: true, specData, services: [{ id: 'svc-api' }, { id: 'svc-web' }] }));
    expect(result.errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    expect(compose.split('  shop-db:\n    image: postgres:16').length - 1).toBe(1);
    expect(compose.split('DATABASE_URL: "postgresql://shop:${SHOP_DB_PASSWORD:?set it in .env}@shop-db:5432/shop"').length - 1).toBe(3);
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('a read-only arrow is not enforced here');
    expect(store.read(`${COMPOSE_ROOT}/.env.example`)).toContain('SHOP_DB_PASSWORD=');
  });

  it('gives a database of genara/sqlite a file in a volume, a migrate step and no postgres container', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ sqlite: true }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;

    expect(compose).toContain('  billing-api-migrate:\n    build:\n      context: ../..\n      dockerfile: databases/billing-api/Dockerfile.migrate');
    expect(compose).toContain('      BILLING_API_DATABASE_URL: "file:/app/data/billing-api.db"');
    expect(compose).toContain('    volumes:\n      - billing-api-data:/app/data');
    expect(compose).toContain('    depends_on:\n      billing-api-migrate:\n        condition: service_completed_successfully');
    expect(compose).toContain('    user: "65532:65532"');
    expect(compose).toContain('volumes:\n  billing-api-data:');
    expect(compose).not.toContain('postgres');
    expect(compose).not.toContain('billing-api-db');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`billing-api.db` holds billing-api; used by billing-api.');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('A named volume per SQLite file, no database server.');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).not.toContain('A container plus a named volume per database');
  });

  it('mounts the SQLite file of a grouped service in its app when the group is not the whole project', async () => {
    const base = withTable(edgeSpec());
    const nest = { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: { groups: [{ name: 'core', serviceIds: ['svc-api'] }] }, rules: {} }, serviceIds: [] };
    const store = new MemoryStore();
    const input = stack({ sqlite: true, acknowledge: true, services: [{ id: 'svc-api' }, { id: 'svc-web' }], specData: { ...base, plugins: [...(base.plugins ?? []), nest] } as ProjectSpecification });
    expect((await runStack(store, input)).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    const core = compose.slice(compose.indexOf('  core:\n'), compose.indexOf('\n  web-frontend:'));
    expect(core).toContain('      BILLING_API_DATABASE_URL: "file:/app/data/billing-api.db"');
    expect(core).toContain('      - billing-api-data:/app/data');
    expect(core).toContain('      billing-api-migrate:\n        condition: service_completed_successfully');
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('`billing-api.db` holds billing-api; used by core.');
  });

  it('keeps every other service of a genara/sqlite project as it was', async () => {
    const specData = withDatabase(edgeSpec(), 'svc-api', 'billing-api');
    const store = new MemoryStore();
    expect((await runStack(store, stack({ sqlite: true, specData, acknowledge: true, services: [{ id: 'svc-api' }, { id: 'svc-web' }] }))).errors).toEqual([]);
    const compose = store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)!;
    const web = compose.split(/\n(?= {2}[a-z-]+:\n)/).find((block) => block.trimStart().startsWith('web-frontend:'))!;
    expect(web).toContain('    user: "1000:1000"');
    expect(web).not.toContain('DATABASE_URL');
    expect(web).not.toContain('billing-api-data');
    expect(web).not.toContain('volumes:');
  });

  it('docker compose config accepts the generated file with a genara/sqlite file', async () => {
    if (!dockerAvailable()) throw new Error('docker compose is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ sqlite: true }));
    const validated = composeConfig(store);
    expect(validated.out).not.toContain('validating');
    expect(validated.ok).toBe(true);
  });

  it('docker compose config accepts the generated file', async () => {
    if (!dockerAvailable()) throw new Error('docker compose is not on PATH');

    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, migrations: true }));

    const validated = composeConfig(store);
    expect(validated.out).not.toContain('validating');
    expect(validated.ok).toBe(true);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack({ prisma: true, migrations: true }));
  });

  it('rewrites README.md when accessControlAllowList adds an internal edge', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ acknowledge: true }));
    expect(store.read(`${COMPOSE_ROOT}/README.md`)).not.toContain('EXPORTED ANYWAY');
    store.write(`${COMPOSE_ROOT}/README.md`, '# hand-edited\n');

    await runStack(store, {
      ...stack({
        acknowledge: true,
        specData: edgeSpec(),
        services: [{ id: 'svc-api' }, { id: 'svc-web' }],
      }),
    });

    expect(store.read(`${COMPOSE_ROOT}/README.md`)).toContain('EXPORTED ANYWAY');
  });

  it('reflects a basePort-only change even with the spec unchanged', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)).toContain('PORT: "3000"');

    await runStack(store, stack({ basePort: 4000 }));
    expect(store.read(`${COMPOSE_ROOT}/docker-compose.yaml`)).toContain('PORT: "4000"');
  });
});
