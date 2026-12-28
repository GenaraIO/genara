import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, installAll, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { pickVersion, readPin } from '../src/versions';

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

const buildSpec = (groups?: unknown[], extra: unknown[] = []): ProjectSpecification =>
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
    plugins: [...(groups === undefined ? [] : [{ id: 'genara/postgresql', version: '2.17.0', configuration: { options: { groups }, rules: {} } }]), ...extra],
  }) as unknown as ProjectSpecification;

// A double for genara/prisma: genara/postgresql only reads that it is installed with its option migrations on.
const prismaDouble = {
  manifest: load({ manifestVersion: 2, id: 'genara/prisma', version: '4.18.0', displayName: 'prisma', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', contributes: { options: [{ kind: 'boolean', key: 'migrations', label: 'Migrations', default: true }] } }),
  module: { apply: async () => {} },
};

/** A plugin that only has to be in the stack. */
const double = (id: string) => ({
  manifest: load({ manifestVersion: 2, id, version: id === 'genara/gitlab-ci-yml' ? '1.23.0' : '1.0.0', displayName: id, description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project' }),
  module: { apply: async () => {} },
});

const buildStack = (specData: ProjectSpecification, others: string[] = []): StackInput => ({
  plugins: [{ manifest: load(manifestJson), module }, ...others.map(double)],
  services: [],
  spec: stubSpec(),
  specData,
});

async function render(specData: ProjectSpecification, others: string[] = []): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData, others));
  expect(result.errors).toEqual([]);
  return store;
}

// The appended migrations come from the transition step, which runStack does not run: call it with a recording workspace.
async function collectMigrations(specData: ProjectSpecification, before: ProjectSpecification | null = null, log: string[] = []): Promise<Map<string, string>> {
  const written = new Map<string, string>();
  const plugins = new Map([['genara/postgresql', { manifest: load(manifestJson), artifactId: 'genara/postgresql' }]]);
  const installed = [...plugins.values()];
  await (module as unknown as { transition: (ctx: unknown) => Promise<void> }).transition({
    specData: installAll(specData, installed),
    before: before && installAll(before, installed),
    plugins: { has: (id: string) => plugins.has(id), get: (id: string) => plugins.get(id) },
    log: (level: string, message: string) => log.push(`${level}: ${message}`),
    workspace: { write: async (path: string, content: string) => void written.set(path, content) },
  });
  return written;
}

const buildVersionSpec = (version: string): ProjectSpecification => {
  const spec = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
  (spec.plugins as unknown as { configuration: { options: Record<string, unknown> } }[])[0]!.configuration.options.version = version;
  return spec;
};

describe('genara/postgresql', () => {
  it('leaves the image and the script to genara/prisma when it deploys the SQL', async () => {
    const store = new MemoryStore();
    const input = buildStack(buildSpec());
    input.plugins.push(prismaDouble);
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.read('databases/order-db/migrations/migration_lock.toml')).toContain('provider = "postgresql"');
    expect(store.list().filter((path) => path.endsWith('migrate.sh') || path.endsWith('Dockerfile.migrate'))).toEqual([]);
  });

  it('gives every relational database its own folder without groups', async () => {
    const store = await render(buildSpec());
    expect(store.list().filter((path) => path.endsWith('/migrate.sh'))).toEqual(['databases/order-db/migrate.sh', 'databases/userdb/migrate.sh']);
    expect(store.read('databases/order-db/schema.sql')).toContain('CREATE TABLE "orders"');
    expect(store.read('databases/order-db/schema.sql')).not.toContain('CREATE TABLE "users"');
    expect(store.read('databases/userdb/schema.sql')).toContain('CREATE TABLE "users"');
    expect(store.read('databases/order-db/migrations/migration_lock.toml')).toContain('provider = "postgresql"');
    expect((await collectMigrations(buildSpec())).get('databases/order-db/migrations/0_init/migration.sql')).toContain('CREATE TABLE "customers"');
  });

  it('ignores the mongodb database and writes no Prisma file', async () => {
    const store = await render(buildSpec());
    expect(store.list().some((path) => path.includes('eventsdb'))).toBe(false);
    expect(store.list().some((path) => path.includes('prisma'))).toBe(false);
  });

  it('puts the databases of a group into one database, a foreign key between them stays a real one', async () => {
    const spec = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
    const store = await render(spec);
    expect(store.list().filter((path) => path.startsWith('databases/')).every((path) => path.startsWith('databases/main/'))).toBe(true);
    const sql = (await collectMigrations(spec)).get('databases/main/migrations/0_init/migration.sql')!;
    expect(sql).toContain('CREATE TABLE "users"');
    expect(sql).toContain('REFERENCES "users"("id")');
    expect(store.read('databases/main/migrate.sh')).toContain('MAIN_DATABASE_URL');
    const dockerfile = store.read('databases/main/Dockerfile.migrate')!;
    expect(dockerfile).toContain('docker build databases/main');
    expect(dockerfile).toContain('FROM alpine:3.22.8@sha256:');
    expect(dockerfile).toContain('RUN apk add --no-cache postgresql17-client=17.12-r0\n');
    expect(dockerfile).toContain('COPY migrate.sh ./\nCOPY migrations ./migrations\nUSER 1000\nCMD ["sh", "migrate.sh"]\n');
  });

  it('reads DATABASE_URL only when there is one database', async () => {
    const one = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]));
    expect(one.read('databases/main/migrate.sh')).toContain('url="${MAIN_DATABASE_URL:-${DATABASE_URL:-}}"');
    const two = await render(buildSpec());
    expect(two.read('databases/userdb/migrate.sh')).toContain('url="${USERDB_DATABASE_URL:-}"');
  });

  it('refuses a group with the name of a database in no group', async () => {
    const result = await runStack(new MemoryStore(), buildStack(buildSpec([{ name: 'userdb', databaseIds: ['d1'] }])));
    expect(result.errors.join('\n')).toContain('Two database files would be named "userdb"');
  });

  it('serves its own list type and refuses one it does not offer', async () => {
    const specData = buildSpec();
    (specData.tables as Record<string, { columns: unknown[] }>).t1!.columns.push({ id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/postgresql/array' });
    expect((await render(specData)).read('databases/order-db/schema.sql')).toContain('"tags" TEXT[]');
    (specData.tables as Record<string, { columns: unknown[] }>).t2!.columns.push({ id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/sqlite/array' });
    const result = await runStack(new MemoryStore(), buildStack(specData));
    expect(result.errors.join('\n')).toContain('no installed plugin offers the list type "genara/sqlite/array"');
  });

  it('leaves a database genara/alembic or genara/goose migrates to them, and drops a group they take whole', async () => {
    const goose = { id: 'genara/goose', version: '1.0.0', configuration: {}, appliesTo: [{ type: 'database', id: 'd2' }] };
    const store = await render(buildSpec(undefined, [goose]), ['genara/goose']);
    expect(store.list().filter((path) => path.endsWith('/schema.sql'))).toEqual(['databases/order-db/schema.sql']);
    const alembic = { id: 'genara/alembic', version: '1.0.0', configuration: {}, appliesTo: [{ type: 'database', id: 'd2' }] };
    const grouped = await render(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }], [alembic]), ['genara/alembic']);
    expect(grouped.read('databases/main/migrate.sh')).toContain('(order-db)');
    expect(grouped.read('databases/main/schema.sql')).not.toContain('"users"');
    const all = { ...alembic, appliesTo: ['d1', 'd2'].map((id) => ({ type: 'database', id })) };
    expect((await render(buildSpec(undefined, [all]), ['genara/alembic'])).list().filter((path) => path.startsWith('databases/'))).toEqual([]);
  });

  it('writes a pipeline per group that checks the SQL with psql, with the image jobs only next to genara/dockerfile', async () => {
    const spec = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
    expect((await render(spec)).list().some((path) => path.endsWith('.gitlab-ci.yml'))).toBe(false);
    const plain = (await render(spec, ['genara/gitlab-ci-yml'])).read('databases/main/.gitlab-ci.yml')!;
    expect(plain).toContain('default: main-database');
    expect(plain).toContain("MAIN_DATABASE_URL: 'postgresql://user:password@db:5432/migrations'");
    expect(plain).toContain('-f "$SERVICE_PATH/schema.sql"');
    expect(plain).not.toContain('kaniko');
    const images = (await render(spec, ['genara/gitlab-ci-yml', 'genara/dockerfile'])).read('databases/main/.gitlab-ci.yml')!;
    expect(images).toContain('"$[[ inputs.unit ]]:image:migrate:arm64":');
    expect(images).toContain('--context "$CI_PROJECT_DIR/$SERVICE_PATH"');
    expect(plain).toContain('  image: postgres:17.12-alpine@sha256:');
    expect(images).toContain('crane tag "$CI_REGISTRY_IMAGE/$SERVICE_NAME:migrate-$CI_COMMIT_SHORT_SHA" migrate');
  });

  it('follows the version option in the migrate image and the CI check', async () => {
    const store = await render(buildVersionSpec('19.0'), ['genara/gitlab-ci-yml']);
    const dockerfile = store.read('databases/main/Dockerfile.migrate')!;
    expect(dockerfile).toContain('FROM alpine:3.25.0@sha256:');
    expect(dockerfile).toContain('RUN apk add --no-cache postgresql19-client=19.0-r1\n');
    expect(store.read('databases/main/.gitlab-ci.yml')).toContain('  image: postgres:19.0-alpine@sha256:');
    expect((await render(buildVersionSpec('15.20'))).read('databases/main/Dockerfile.migrate')).toContain('postgresql15-client=15.20-r0');
  });

  it('falls back to 17.12 for a version it does not pin', () => {
    expect(pickVersion('14.1')).toBe('17.12');
    expect(pickVersion(undefined)).toBe('17.12');
    expect(readPin('14.1').client).toBe('postgresql17-client=17.12-r0');
  });

  it('warns once the major differs from the last render, not on a new minor or a first render', async () => {
    const log: string[] = [];
    await collectMigrations(buildVersionSpec('18.7'), buildVersionSpec('17.12'), log);
    expect(log).toEqual([expect.stringContaining('warn: PostgreSQL 17.12 -> 18.7 is a major upgrade')]);
    const quiet: string[] = [];
    await collectMigrations(buildVersionSpec('17.12'), buildSpec(), quiet);
    await collectMigrations(buildVersionSpec('19.0'), null, quiet);
    expect(quiet).toEqual([]);
  });

  it('leaves the pipeline to genara/prisma when it deploys the SQL', async () => {
    const store = new MemoryStore();
    const input = buildStack(buildSpec(), ['genara/gitlab-ci-yml']);
    input.plugins.push(prismaDouble);
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('.gitlab-ci.yml'))).toBe(false);
  });

  it('writes the same files twice', async () => {
    await assertDeterministic(buildStack(buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }])));
  });

  it('writes nothing for a project without a relational database', async () => {
    const specData = buildSpec();
    specData.tables = {} as never;
    specData.databases = { d3: specData.databases!.d3 } as never;
    expect((await render(specData)).list().filter((path) => path.startsWith('databases/'))).toEqual([]);
  });
});

// A stand-in psql: logs every call and its input, and answers the lookup from a file of applied names.
const FAKE_PSQL = `#!/bin/sh
log="$FAKE_PSQL_DIR/calls.log"
echo "ARGS $*" >> "$log"
case "$*" in
  *"SELECT 1 FROM _genara_migrations"*)
    # The text between the quotes after "name = ": the migration asked for.
    name=$(printf '%s' "$*" | sed -n "s/.*name = '\\([^']*\\)'.*/\\1/p")
    grep -qx "$name" "$FAKE_PSQL_DIR/applied" 2>/dev/null && echo 1
    exit 0 ;;
  *" -c "*) exit 0 ;;
esac
input=$(cat)
echo "$input" >> "$log"
# Only the INSERT line of a migration: its quoted name is noted as applied.
printf '%s\\n' "$input" | sed -n "s/^INSERT INTO _genara_migrations (name) VALUES ('\\([^']*\\)');$/\\1/p" >> "$FAKE_PSQL_DIR/applied"
`;

describe('migrate.sh', () => {
  it('stops without a URL, applies each migration once in a transaction and skips it the next time', async () => {
    const spec = buildSpec([{ name: 'main', databaseIds: ['d1', 'd2'] }]);
    const store = await render(spec);
    const root = mkdtempSync(join(tmpdir(), 'genara-postgresql-'));
    try {
      const files = new Map(store.list().filter((entry) => entry.startsWith('databases/main/')).map((entry) => [entry, store.read(entry)!]));
      for (const [path, content] of await collectMigrations(spec)) files.set(path, content);
      files.set('databases/main/migrations/20260101000000_genara_00000000/migration.sql', 'SELECT 2;\n');
      for (const [path, content] of files) {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), content);
      }
      mkdirSync(join(root, 'bin'));
      writeFileSync(join(root, 'bin/psql'), FAKE_PSQL);
      chmodSync(join(root, 'bin/psql'), 0o755);
      const script = join(root, 'databases/main/migrate.sh');
      const env = { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, FAKE_PSQL_DIR: root, DATABASE_URL: '' };
      // The message names the missing key anywhere in the error text.
      expect(() => execFileSync('sh', [script], { env: { ...env, MAIN_DATABASE_URL: '' }, stdio: 'pipe' })).toThrow(/MAIN_DATABASE_URL is not set/);
      const run = () => execFileSync('sh', [script], { env: { ...env, MAIN_DATABASE_URL: 'postgresql://db/main' }, encoding: 'utf8' });
      expect(run()).toBe('applied 0_init\napplied 20260101000000_genara_00000000\n');
      expect(run()).toBe('');
      const log = readFileSync(join(root, 'calls.log'), 'utf8');
      expect(log).toContain('ARGS postgresql://db/main -qX -v ON_ERROR_STOP=1 -c CREATE TABLE IF NOT EXISTS "_genara_migrations"');
      expect(log).toContain(`BEGIN;\n-- CreateSchema`);
      expect(log).toContain(`INSERT INTO _genara_migrations (name) VALUES ('0_init');\nCOMMIT;`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
