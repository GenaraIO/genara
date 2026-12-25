import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import type { AppliedPluginInfo, PluginContext } from '../src/context.js';
import { BUCKETS_PLUGIN, DATABASES_PLUGIN, bucketLayout, databaseLayout, usesOf } from '../src/databases.js';
import { buildGraph } from '../src/graph.js';
import { connectionsOf, db, ep, tool } from './fixtures/spec-helpers.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const service = (id: string, name: string) => ({ id, name, createdAt: now, updatedAt: now });

const spec = () =>
  ({
    name: 'p',
    slug: 'p',
    services: {
      's-order': service('s-order', 'order-service'),
      's-user': service('s-user', 'user-service'),
      's-web': service('s-web', 'web'),
    },
    endpoints: {
      'e-order': { serviceId: 's-order', name: 'createOrder', method: 'POST', path: '/orders' },
      'e-user': { serviceId: 's-user', name: 'getUser', method: 'GET', path: '/users' },
    },
    functions: {},
    databases: { 'db-shop': { name: 'shopdb' }, 'db-empty': { name: 'archive', engine: 'mongodb' } },
    externalTools: { 't-files': { name: 'files' }, 't-unused': { name: 'unused' } },
    plugins: [{ id: 'genara/buckets', version: '1.0.0', enabled: true, serviceIds: [], toolIds: ['t-files', 't-gone'] }],
    connections: connectionsOf([ep('e-order'), db('db-shop')], [ep('e-user'), db('db-shop'), 'read'], [ep('e-order'), tool('t-files')]),
    flows: {},
    variables: {},
    variableServiceAssociations: {},
  }) as unknown as ProjectSpecification;

describe('databaseLayout', () => {
  it('lists every database of the spec with the services its connections reach it from', () => {
    expect(databaseLayout(spec())).toEqual([
      { id: 'db-empty', name: 'archive', kind: 'collection', engine: 'mongodb', services: [] },
      {
        id: 'db-shop',
        name: 'shopdb',
        kind: 'relational',
        engine: 'postgresql',
        services: [
          { serviceId: 's-order', name: 'order-service', level: 'readwrite' },
          { serviceId: 's-user', name: 'user-service', level: 'read' },
        ],
      },
    ]);
    expect(usesOf(databaseLayout(spec()), 's-user')).toEqual([{ name: 'shopdb', level: 'read', engine: 'postgresql' }]);
    expect(usesOf(bucketLayout(spec()), 's-order')).toEqual([{ name: 'files', level: 'readwrite' }]);
    expect(usesOf(databaseLayout(spec()), 's-web')).toEqual([]);
  });

  it('narrows to the databases an installation is scoped to, and to all without a scope', () => {
    const scoped = (databaseIds?: string[]) =>
      ({ ...spec(), plugins: [{ id: 'genara/monolith-sqlite', version: '0.1.0', enabled: true, serviceIds: [], ...(databaseIds ? { databaseIds } : {}) }] }) as unknown as ProjectSpecification;
    expect(databaseLayout(scoped(['db-shop']), 'genara/monolith-sqlite').map((database) => database.id)).toEqual(['db-shop']);
    expect(databaseLayout(scoped([]), 'genara/monolith-sqlite')).toHaveLength(2);
    expect(databaseLayout(scoped(['db-shop']), 'genara/other')).toHaveLength(2);
    expect(databaseLayout(scoped(['db-shop']))).toHaveLength(2);
  });

  it('lists every tool the buckets plugin is installed on, ignores a gone tool and a disabled installation', () => {
    expect(bucketLayout(spec())).toEqual([
      { id: 't-files', name: 'files', services: [{ serviceId: 's-order', name: 'order-service', level: 'readwrite' }] },
    ]);
  });

  it('sorts buckets and their services by name', () => {
    const wide = spec() as ProjectSpecification & { externalTools: Record<string, { name: string }> };
    wide.externalTools['t-aaa'] = { name: 'aaa' };
    wide.plugins![0]!.toolIds!.push('t-aaa');
    wide.connections = { ...wide.connections, ...connectionsOf([ep('e-user'), tool('t-files')], [ep('e-user'), tool('t-aaa')]) };
    const layout = bucketLayout(wide);
    expect(layout.map((bucket) => bucket.name)).toEqual(['aaa', 'files']);
    expect(layout[1]!.services.map((member) => member.name)).toEqual(['order-service', 'user-service']);
  });

  it('reads nothing from a spec without databases or tools', () => {
    const bare = { ...spec(), databases: undefined, externalTools: undefined } as unknown as ProjectSpecification;
    expect(databaseLayout(bare)).toEqual([]);
    expect(bucketLayout(bare)).toEqual([]);
    const disabled = { ...spec(), plugins: [{ id: 'genara/buckets', version: '1.0.0', enabled: false, serviceIds: [], toolIds: ['t-files'] }] } as unknown as ProjectSpecification;
    expect(bucketLayout(disabled)).toEqual([]);
  });
});

describe('the graph with genara/databases and genara/buckets', () => {
  const ctx = (installed: string[]): PluginContext =>
    ({
      specData: spec(),
      config: { options: {}, rules: {} },
      serviceConfig: {},
      plugins: { has: (id: string) => installed.includes(id), get: () => undefined, all: () => [] },
      workspace: {} as PluginContext['workspace'],
      spec: {} as PluginContext['spec'],
      log: () => {},
    }) as PluginContext;

  it('gives each workload the databases and buckets it reaches, and lists them on the graph', () => {
    const graph = buildGraph(ctx([DATABASES_PLUGIN, BUCKETS_PLUGIN]));
    const byName = Object.fromEntries(graph.workloads.map((workload) => [workload.name, workload]));
    expect(byName['order-service']).toMatchObject({
      database: true,
      databases: [{ name: 'shopdb', level: 'readwrite' }],
      buckets: [{ name: 'files', level: 'readwrite' }],
    });
    expect(byName.web).toMatchObject({ database: false, databases: [], buckets: [] });
    expect(graph.databases.map((database) => database.name)).toEqual(['archive', 'shopdb']);
    expect(graph.buckets.map((bucket) => bucket.name)).toEqual(['files']);
  });

  it('knows no databases or buckets when neither plugin is installed and prisma wrote nothing', () => {
    const graph = buildGraph(ctx([]));
    expect(graph.databases).toEqual([]);
    expect(graph.buckets).toEqual([]);
    expect(graph.workloads.every((workload) => !workload.database && workload.databases.length === 0)).toBe(true);
  });
});

describe('the graph with a plugin declaring contributes.databaseLayout', () => {
  type Owner = { id: string; kinds?: string[]; databaseIds?: string[] };
  const ctx = (owners: Owner[], installed: string[] = []): PluginContext => {
    const applied = owners.map((owner) => ({
      id: owner.id,
      version: '1.0.0',
      manifest: { contributes: owner.kinds ? { databaseLayout: { kinds: owner.kinds } } : {} },
    })) as unknown as AppliedPluginInfo[];
    const ids = [...installed, ...owners.map((owner) => owner.id)];
    const base = spec();
    const scoped = owners.map((owner) => ({ id: owner.id, version: '1.0.0', enabled: true, serviceIds: [], ...(owner.databaseIds ? { databaseIds: owner.databaseIds } : {}) }));
    return {
      specData: { ...base, plugins: [...(base.plugins ?? []), ...scoped] } as ProjectSpecification,
      config: { options: {}, rules: {} },
      serviceConfig: {},
      plugins: {
        has: (id: string) => ids.includes(id),
        get: (id: string) => applied.find((plugin) => plugin.id === id),
        all: () => applied,
      },
      workspace: {} as PluginContext['workspace'],
      spec: {} as PluginContext['spec'],
      log: () => {},
    } as PluginContext;
  };

  it('lays out the databases of its kinds and gives the workloads their uses', () => {
    const graph = buildGraph(ctx([{ id: 'genara/postgresql', kinds: ['relational'] }]));
    expect(graph.databases.map((database) => database.id)).toEqual(['db-shop']);
    const byName = Object.fromEntries(graph.workloads.map((workload) => [workload.name, workload]));
    expect(byName['order-service']).toMatchObject({ database: true, databases: [{ name: 'shopdb', level: 'readwrite', engine: 'postgresql' }] });
    expect(byName['user-service']).toMatchObject({ database: true, databases: [{ name: 'shopdb', level: 'read' }] });
    expect(byName.web).toMatchObject({ database: false, databases: [] });
  });

  it('filters by kind: a collection plugin lays out only the collection database', () => {
    const graph = buildGraph(ctx([{ id: 'genara/mongodb', kinds: ['collection'] }]));
    expect(graph.databases.map((database) => database.name)).toEqual(['archive']);
    expect(graph.workloads.every((workload) => !workload.database)).toBe(true);
  });

  it('merges several plugins by name and keeps an installation to its databaseIds', () => {
    const both = buildGraph(ctx([{ id: 'genara/postgresql', kinds: ['relational'] }, { id: 'genara/mongodb', kinds: ['collection'] }]));
    expect(both.databases.map((database) => database.name)).toEqual(['archive', 'shopdb']);
    const narrowed = buildGraph(ctx([{ id: 'genara/any', kinds: ['relational', 'collection'], databaseIds: ['db-empty'] }]));
    expect(narrowed.databases.map((database) => database.id)).toEqual(['db-empty']);
  });

  it('renders an old stack with genara/databases exactly as before, whatever else declares a layout', () => {
    const before = buildGraph(ctx([], [DATABASES_PLUGIN, BUCKETS_PLUGIN]));
    const withOwner = buildGraph(ctx([{ id: 'genara/mongodb', kinds: ['collection'] }], [DATABASES_PLUGIN, BUCKETS_PLUGIN]));
    expect(withOwner).toEqual(before);
    expect(before.databases.map((database) => database.name)).toEqual(['archive', 'shopdb']);
  });

  it('lays out nothing when no plugin declares a layout and genara/databases is absent', () => {
    const graph = buildGraph(ctx([{ id: 'genara/typescript' }]));
    expect(graph.databases).toEqual([]);
    expect(graph.workloads.every((workload) => !workload.database && workload.databases.length === 0)).toBe(true);
  });
});

describe('withDatabase (testing harness)', () => {
  it('connects a service to a new database through a workflow arrow', async () => {
    const { withDatabase } = await import('./fixtures/spec-helpers.js');
    const { MINI_SPEC } = await import('./fixtures/mini-spec.js');
    const specData = withDatabase(MINI_SPEC, 'svc-api', 'billingdb', 'read');
    expect(databaseLayout(specData)).toEqual([
      { id: 'db-billingdb', name: 'billingdb', kind: 'relational', engine: 'postgresql', services: [{ serviceId: 'svc-api', name: 'billing-api', level: 'read' }] },
    ]);
    const documents = withDatabase(MINI_SPEC, 'svc-api', 'feeds', 'readwrite', 'mongodb');
    expect(documents.databases?.['db-feeds']).toEqual({ name: 'feeds', engine: 'mongodb', validation: 'strict' });
    expect(documents.collections?.['c-feeds']).toMatchObject({ databaseId: 'db-feeds', name: 'records' });
    expect(documents.tables?.['t-feeds']).toBeUndefined();
    expect(() => withDatabase(MINI_SPEC, 'svc-none', 'x')).toThrow('svc-none has no endpoint');
  });

  it('withBucket connects a service to a new bucket the same way', async () => {
    const { withBucket } = await import('./fixtures/spec-helpers.js');
    const { MINI_SPEC } = await import('./fixtures/mini-spec.js');
    expect(bucketLayout(withBucket(MINI_SPEC, 'svc-api', 'files'))).toEqual([
      { id: 't-files', name: 'files', services: [{ serviceId: 'svc-api', name: 'billing-api', level: 'readwrite' }] },
    ]);
    expect(bucketLayout(withBucket(withBucket(MINI_SPEC, 'svc-api', 'files'), 'svc-api', 'more')).map((bucket) => bucket.id)).toEqual(['t-files', 't-more']);
    expect(() => withBucket(MINI_SPEC, 'svc-none', 'x')).toThrow('svc-none has no endpoint');
  });
});
