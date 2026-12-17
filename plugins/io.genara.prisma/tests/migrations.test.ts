import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, withDatabase, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import postgresqlManifestJson from 'io.genara.postgresql/plugin.json';
import postgresqlModule from 'io.genara.postgresql/src/apply';
import ciManifestJson from 'io.genara.gitlab-ci-yml/plugin.json';
import ciModule from 'io.genara.gitlab-ci-yml/src/apply';
import sqliteManifestJson from 'io.genara.sqlite/plugin.json';
import sqliteModule from 'io.genara.sqlite/src/apply';
import dockerManifestJson from 'io.genara.dockerfile/plugin.json';
import dockerModule from 'io.genara.dockerfile/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

type Options = { ci?: boolean; docker?: boolean; options?: Record<string, boolean | string> };

const stack = ({ ci = true, docker = true, options }: Options = {}): StackInput => {
  const plugins: StackInput['plugins'] = [
    { manifest: load(postgresqlManifestJson), module: postgresqlModule },
  ];
  if (ci) plugins.push({ manifest: load(ciManifestJson), module: ciModule });
  if (docker) plugins.push({ manifest: load(dockerManifestJson), module: dockerModule });
  plugins.push({ manifest, module, config: options ? { options: options as never } : undefined });
  return { plugins, services: [{ id: 'svc-api' }], spec: stubSpec(), specData: WITH_TABLE };
};

const WITH_TABLE = withDatabase(MINI_SPEC, 'svc-api', 'billing-api');

const SERVICE = 'databases/billing-api';
const CI = `${SERVICE}/.gitlab-ci.yml`;
const BASE_CI = 'services/.gitlab-ci-service-base.yml';

// GitLab's `!reference` tag is not YAML the parser knows; the shape of the jobs is what matters here.
// The spec/inputs header is its own YAML document; the jobs live in the last one.
const parseCi = (text: string): Record<string, unknown> =>
  Bun.YAML.parse(text.split(/^---$/m).pop()!.replace(/!reference /g, '')) as Record<string, unknown>;

const U = '$[[ inputs.unit ]]';

const jobsOf = (text: string): string[] => Object.keys(parseCi(text)).filter((key) => !key.startsWith('.'));

describe('genara/prisma deploying the migrations', () => {
  it('writes the migrate image of each database', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const dockerfile = store.read(`${SERVICE}/Dockerfile.migrate`)!;
    expect(dockerfile).toContain('FROM node:24-bookworm-slim');
    expect(dockerfile).toContain('COPY --chown=1000:1000 package.json prisma.config.ts ./');
    expect(dockerfile).toContain('CMD ["node_modules/.bin/prisma", "migrate", "deploy"]');
    expect(dockerfile).toContain('COPY --chown=1000:1000 migrations ./migrations');
    expect(store.read('services/billing-api/Dockerfile.migrate')).toBeNull();
    // The SQL is io.genara.postgresql's; Prisma reads it from migrations/ next to its own schema.
    expect(store.read(`${SERVICE}/prisma.config.ts`)).toContain('path: "migrations"');
    expect(store.read(`${SERVICE}/prisma/schema.prisma`)).toContain('model Record {');
    expect(store.read(`${SERVICE}/migrate.sh`)).toBeNull();
    expect(JSON.parse(store.read(`${SERVICE}/package.json`)!).scripts['migrate:deploy']).toBe('prisma migrate deploy');
  });

  it('leaves the deploy to io.genara.postgresql with the option migrations off', async () => {
    const input = stack({ options: { migrations: false } });
    input.specData = { ...WITH_TABLE, plugins: [...(WITH_TABLE.plugins ?? []), { id: 'genara/prisma', version: '4.18.0', enabled: true, configuration: { options: { migrations: false }, rules: {} }, serviceIds: [] }] } as typeof WITH_TABLE;
    const store = new MemoryStore();
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.read(`${SERVICE}/migrate.sh`)).not.toBeNull();
    expect(store.read(`${SERVICE}/Dockerfile.migrate`)).toContain('psql');
    expect(store.read(`${SERVICE}/prisma.config.ts`)).toBeNull();
  });

  it('builds a migrate chain only for the databases io.genara.postgresql was chosen for', async () => {
    const specData = withDatabase(WITH_TABLE, 'svc-api', 'archive');
    specData.plugins = [
      ...(specData.plugins ?? []),
      { id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { rules: {}, options: {} }, serviceIds: [], databaseIds: ['db-billing-api'] },
    ] as typeof specData.plugins;
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(), specData });
    expect(result.errors).toEqual([]);
    expect(store.read(`${SERVICE}/Dockerfile.migrate`)).not.toBeNull();
    expect(store.read('databases/archive/Dockerfile.migrate')).toBeNull();
  });

  it('builds no migrate chain for a MongoDB database', async () => {
    const input = { ...stack(), specData: withDatabase(WITH_TABLE, 'svc-api', 'feeds', 'readwrite', 'mongodb') };
    const store = new MemoryStore();
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.read(`${SERVICE}/Dockerfile.migrate`)).not.toBeNull();
    expect(store.read('databases/feeds/Dockerfile.migrate')).toBeNull();
    expect(store.read('databases/feeds/.gitlab-ci.yml')).toBeNull();
  });

  it('appends a drift gate and the migrate image chain as valid YAML, once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());

    const ci = store.read(CI)!;
    expect(ci.split(`${U}:migrations:drift":`).length - 1).toBe(1);
    expect(jobsOf(ci)).toEqual(expect.arrayContaining([`${U}:test`, `${U}:migrations:drift`, `${U}:build:migrate`, `${U}:image:migrate:amd64`, `${U}:image:migrate:arm64`, `${U}:manifest:migrate`]));
    expect(jobsOf(ci)).not.toContain(`${U}:migrations:derive`);
    const drift = (parseCi(ci) as Record<string, { script: string[]; services: { name: string }[] }>)[`${U}:migrations:drift`]!;
    expect(drift.services[0]!.name).toBe('postgres:16');
    expect(drift.script.join('\n')).toContain('prisma migrate deploy');
    expect(drift.script.join('\n')).toContain('--script --exit-code');

    const base = store.read(BASE_CI)!;
    expect(base.split('.image-migrate:').length - 1).toBe(1);
    const templates = parseCi(base) as Record<string, { needs?: string[] }>;
    expect(templates['.image-migrate']!.needs).toEqual([`${U}:build:migrate`]);
    expect(templates['.manifest-migrate']!.needs).toEqual([`${U}:image:migrate:amd64`, `${U}:image:migrate:arm64`]);
    expect(base).toContain('Dockerfile.migrate');
  });

  it('adds the manual derive job only when asked, with the chosen Postgres major', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ options: { deriveMigrations: true, postgresMajor: '17' } }));
    const jobs = parseCi(store.read(CI)!) as Record<string, { when?: string; services?: { name: string }[]; script: string[] }>;
    expect(jobs[`${U}:migrations:derive`]!.when).toBe('manual');
    expect(jobs[`${U}:migrations:derive`]!.services![0]!.name).toBe('postgres:17');
    expect(jobs[`${U}:migrations:drift`]!.services![0]!.name).toBe('postgres:17');
    expect(jobs[`${U}:migrations:derive`]!.script.join('\n')).toContain('MIGRATIONS_PUSH_TOKEN');
    expect(jobs[`${U}:migrations:derive`]!.script.join('\n')).toContain('--output "migrations/$name/migration.sql"');
  });

  it('without gitlab-ci it writes only the files; without dockerfile no image jobs', async () => {
    const noCi = new MemoryStore();
    await runStack(noCi, stack({ ci: false, docker: false }));
    expect(noCi.read(`${SERVICE}/Dockerfile.migrate`)).not.toBeNull();
    expect(noCi.read(CI)).toBeNull();

    const noDocker = new MemoryStore();
    await runStack(noDocker, stack({ docker: false }));
    const jobs = jobsOf(noDocker.read(CI)!);
    expect(jobs).toContain(`${U}:migrations:drift`);
    expect(jobs).not.toContain(`${U}:build:migrate`);
    expect(noDocker.read(BASE_CI)).not.toContain('.image-migrate:');
  });

  it('writes nothing without genara/postgresql and without genara/sqlite, and nothing for a project without tables', async () => {
    const plugins = stack().plugins.filter((plugin) => plugin.manifest.id !== 'genara/postgresql');
    const none = new MemoryStore();
    expect((await runStack(none, { ...stack(), plugins })).errors).toEqual([]);
    expect(none.list().some((path) => path.endsWith('Dockerfile.migrate'))).toBe(false);

    const empty = new MemoryStore();
    await runStack(empty, { ...stack(), specData: MINI_SPEC });
    expect(empty.list().some((path) => path.endsWith('Dockerfile.migrate'))).toBe(false);
  });

  it('deploys the SQL of a genara/sqlite file with prisma migrate deploy, one image per file', async () => {
    const plugins: StackInput['plugins'] = [
      { manifest: load(sqliteManifestJson), module: sqliteModule },
      { manifest, module },
    ];
    const store = new MemoryStore();
    const result = await runStack(store, { plugins, services: [{ id: 'svc-api' }], spec: stubSpec(), specData: WITH_TABLE });
    expect(result.errors).toEqual([]);
    const image = store.read(`${SERVICE}/Dockerfile.migrate`)!;
    expect(image).toContain('COPY databases/billing-api/prisma ./prisma');
    expect(image).toContain('ENV BILLING_API_DATABASE_URL=file:/data/billing-api.db');
    expect(image).toContain('CMD ["node_modules/.bin/prisma", "migrate", "deploy"]');
    expect(store.read(`${SERVICE}/prisma/schema.prisma`)).toContain('provider = "sqlite"');
    expect(store.read(`${SERVICE}/prisma.config.ts`)).toContain('process.env["BILLING_API_DATABASE_URL"]');
    // genara/sqlite saw the option and left the script and its own image out.
    expect(store.list().some((path) => path.endsWith('migrate.sh'))).toBe(false);
    expect(store.read(`${SERVICE}/prisma/migrations/migration_lock.toml`)).toContain('provider = "sqlite"');
    expect(store.read(CI)).toBeNull();
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack({ options: { deriveMigrations: true } }));
  });
});
