import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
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
const buildSpec = (scope?: string[]): ProjectSpecification =>
  ({
    ...MINI_SPEC,
    databases: {
      d1: { name: 'feeds', engine: 'mongodb', createdAt: now, updatedAt: now },
      d2: { name: 'audit-db', engine: 'mongodb', validation: 'warn', createdAt: now, updatedAt: now },
      d3: { name: 'userdb', engine: 'postgresql', createdAt: now, updatedAt: now },
    },
    collections: {
      c1: { databaseId: 'd1', name: 'posts', timestamps: true, fields: [{ name: 'kind', type: 'string', enumId: 'e-kind' }], indexes: [] },
      c2: { databaseId: 'd2', name: 'events', timestamps: false, fields: [{ name: 'at', type: 'date' }], indexes: [] },
    },
    enums: { 'e-kind': { name: 'Kind', kind: 'string', members: [{ name: 'A', value: 'a' }, { name: 'B', value: 'b' }] } },
    plugins: scope === undefined ? [] : [{ id: 'genara/mongodb', version: '2.17.0', enabled: true, configuration: {}, databaseIds: scope }],
  }) as unknown as ProjectSpecification;

const gitlabCi = {
  manifest: load({ manifestVersion: 2, id: 'genara/gitlab-ci-yml', version: '1.22.0', displayName: 'gitlab-ci', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project' }),
  module: { apply: async () => {} },
};

const buildStack = (specData: ProjectSpecification, withCi = false): StackInput => ({
  plugins: [...(withCi ? [gitlabCi] : []), { manifest: load(manifestJson), module }],
  services: [],
  spec: stubSpec(),
  specData,
});

async function render(specData: ProjectSpecification, withCi = false): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData, withCi));
  expect(result.errors).toEqual([]);
  return store;
}

describe('genara/mongodb', () => {
  it('writes one folder per MongoDB database and none for the relational one', async () => {
    const store = await render(buildSpec());
    expect(store.list().filter((path) => path.startsWith('databases/')).sort()).toEqual([
      'databases/audit-db/Dockerfile.migrate',
      'databases/audit-db/README.md',
      'databases/audit-db/collections.json',
      'databases/audit-db/migrate.mjs',
      'databases/audit-db/package.json',
      'databases/feeds/Dockerfile.migrate',
      'databases/feeds/README.md',
      'databases/feeds/collections.json',
      'databases/feeds/migrate.mjs',
      'databases/feeds/package.json',
    ]);
  });

  it('plans the collections with the validation of their database and the allowed values of an enum', async () => {
    const store = await render(buildSpec());
    const feeds = JSON.parse(store.read('databases/feeds/collections.json')!);
    expect(feeds.collections[0]).toMatchObject({ name: 'posts', validationAction: 'error' });
    expect(feeds.collections[0].validator.$jsonSchema.properties.kind).toEqual({ bsonType: 'string', enum: ['a', 'b'] });
    expect(JSON.parse(store.read('databases/audit-db/collections.json')!).collections[0].validationAction).toBe('warn');
    expect(store.read('databases/audit-db/migrate.mjs')).toContain('process.env.AUDIT_DB_DATABASE_URL || process.env.MONGODB_URI');
    expect(store.read('databases/audit-db/Dockerfile.migrate')).toContain('docker build -f databases/audit-db/Dockerfile.migrate .');
    expect(JSON.parse(store.read('databases/feeds/package.json')!)).toMatchObject({ name: 'feeds-database', scripts: { 'migrate:deploy': 'node migrate.mjs' } });
    expect(store.read('databases/feeds/README.md')).toContain('FEEDS_DATABASE_URL=mongodb://… bun run migrate:deploy');
  });

  it('writes a pipeline per database only next to io.genara.gitlab-ci-yml', async () => {
    const store = await render(buildSpec(), true);
    expect(store.read('databases/feeds/.gitlab-ci.yml')).toContain('SERVICE_PATH: databases/feeds');
    expect(store.read('databases/feeds/.gitlab-ci.yml')).toContain('node --check migrate.mjs');
  });

  it('keeps to the databases of its scope', async () => {
    const store = await render(buildSpec(['d2']));
    expect(store.list().some((path) => path.startsWith('databases/feeds/'))).toBe(false);
    expect(store.read('databases/audit-db/collections.json')).not.toBeNull();
  });

  it('writes nothing for a project without a MongoDB database', async () => {
    const specData = buildSpec();
    specData.databases = { d3: specData.databases!.d3 } as never;
    expect((await render(specData)).list().filter((path) => path.startsWith('databases/'))).toEqual([]);
  });

  it('puts the databases of a group into one MongoDB database, each collection with the validation of its own', async () => {
    const specData = buildSpec();
    (specData as { plugins: unknown[] }).plugins = [{ id: 'genara/mongodb', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'docs', databaseIds: ['d1', 'd2'] }] }, rules: {} }, serviceIds: [] }];
    const store = await render(specData);
    expect(store.list().filter((path) => path.startsWith('databases/')).every((path) => path.startsWith('databases/docs/'))).toBe(true);
    const plan = JSON.parse(store.read('databases/docs/collections.json')!);
    expect(plan.collections.map((collection: { name: string; validationAction: string }) => [collection.name, collection.validationAction])).toEqual([['events', 'warn'], ['posts', 'error']]);
    expect(store.read('databases/docs/migrate.mjs')).toContain('process.env.DOCS_DATABASE_URL');
    expect(store.read('databases/docs/README.md')).toContain('come from `audit-db`, `feeds` in Genara');
  });

  it('refuses a group whose databases have collections of the same name', async () => {
    const specData = buildSpec();
    (specData.collections as Record<string, { name: string }>).c2!.name = 'posts';
    (specData as { plugins: unknown[] }).plugins = [{ id: 'genara/mongodb', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'docs', databaseIds: ['d1', 'd2'] }] }, rules: {} }, serviceIds: [] }];
    const result = await runStack(new MemoryStore(), buildStack(specData));
    expect(result.errors.join('\n')).toContain('would hold two collections named "posts"');
  });

  it('writes the same files twice', async () => {
    await assertDeterministic(buildStack(buildSpec(), true));
  });

  it('writes a migrate.mjs node can parse', async () => {
    const store = await render(buildSpec());
    const root = mkdtempSync(join(tmpdir(), 'genara-mongodb-'));
    try {
      mkdirSync(join(root, 'feeds'));
      writeFileSync(join(root, 'feeds/migrate.mjs'), store.read('databases/feeds/migrate.mjs')!);
      expect(() => execFileSync(process.execPath, ['build', '--no-bundle', join(root, 'feeds/migrate.mjs')], { stdio: 'pipe' })).not.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
