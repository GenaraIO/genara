import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import type { PluginContext } from '../src/context.js';
import { buildAppGraph, buildAppUnits, appliesToUnit, buildDatabaseFiles, ciFileOf, inUnit, mergeDatabaseFiles, optionsFor } from '../src/apps.js';
import { collectLinks, mapToolEdges, mergeUses } from '../src/apps.js';
import { buildGraph } from '../src/graph.js';
import { connectionsOf, cron, ep, fn, install, withDatabase } from './fixtures/spec-helpers.js';
import { MINI_SPEC } from './fixtures/mini-spec.js';

const now = new Date('2026-01-01T00:00:00.000Z');
const stamps = { createdAt: now, updatedAt: now };

const nestjsManifest = { id: 'genara/nestjs', contributes: {} };

/** The workloads of a spec, keyed by name. */
const workloadsOf = (groups: { name: string; serviceIds: string[] }[]) => Object.fromEntries(groups.map((group) => [`wl-${group.name}`, group]));

// web-frontend calls billing-api; billing-api and reporting call each other. web-frontend and billing-api have endpoints.
function threeServices(groups: { name: string; serviceIds: string[] }[], extra: Partial<ProjectSpecification> = {}): PluginContext {
  const service = (id: string, name: string) => ({ ...stamps, id, name });
  const endpoint = (id: string, name: string, method: string, path: string, serviceId: string) => ({ ...stamps, id, name, method, path, serviceId });
  const specData = {
    name: 'p',
    slug: 'p',
    services: { 'svc-web': service('svc-web', 'web-frontend'), 'svc-api': service('svc-api', 'billing-api'), 'svc-rep': service('svc-rep', 'reporting') },
    endpoints: {
      'e-web': endpoint('e-web', 'index', 'GET', '/', 'svc-web'),
      'e-1': endpoint('e-1', 'createInvoice', 'POST', '/invoices', 'svc-api'),
      'e-2': endpoint('e-2', 'refresh', 'POST', '/refresh', 'svc-rep'),
    },
    functions: {},
    connections: connectionsOf([ep('e-web'), ep('e-1')], [ep('e-2'), ep('e-1')], [ep('e-1'), ep('e-2')]),
    flows: {},
    workloads: workloadsOf(groups),
    variables: {},
    variableServiceAssociations: {},
    plugins: [install('genara/nestjs', { service: ['svc-web', 'svc-api', 'svc-rep'] })],
    ...extra,
  } as unknown as ProjectSpecification;
  return {
    specData,
    config: { options: {}, rules: {} },
    configFor: () => ({ options: {}, rules: {} }),
    plugins: { has: () => false, get: (id: string) => (id === 'genara/nestjs' ? ({ id, manifest: nestjsManifest } as never) : undefined), all: () => [] },
    workspace: {} as PluginContext['workspace'],
    spec: {} as PluginContext['spec'],
    log: () => {},
  };
}

describe('buildAppUnits', () => {
  it('makes every service an app without workloads', () => {
    expect(buildAppUnits(threeServices([])).map((unit) => [unit.name, unit.grouped])).toEqual([['billing-api', false], ['reporting', false], ['web-frontend', false]]);
  });

  it('puts every workload in services/<name>, the one with every service too', () => {
    const partial = buildAppUnits(threeServices([{ name: 'core', serviceIds: ['svc-api', 'svc-rep'] }]));
    expect(partial.map((unit) => [unit.name, unit.dir])).toEqual([['core', 'services/core'], ['web-frontend', 'services/web-frontend']]);
    expect(buildAppUnits(threeServices([{ name: 'app', serviceIds: ['svc-api', 'svc-rep', 'svc-web'] }]))).toEqual([
      { name: 'app', dir: 'services/app', serviceIds: ['svc-api', 'svc-rep', 'svc-web'], grouped: true },
    ]);
  });

  it('keeps a workload to the services genara/nestjs applies to, and drops one left empty', () => {
    const ctx = threeServices([{ name: 'core', serviceIds: ['svc-api', 'svc-rep'] }, { name: 'edge', serviceIds: ['svc-web', 'svc-gone'] }]);
    const scoped = { ...ctx, specData: { ...ctx.specData, plugins: [install('genara/nestjs', { service: ['svc-api'] })] } };
    expect(buildAppUnits(scoped).map((unit) => [unit.name, unit.serviceIds])).toEqual([['core', ['svc-api']], ['reporting', ['svc-rep']], ['web-frontend', ['svc-web']]]);
  });

  it('keeps every member of a workload in a project without genara/nestjs, and none when it applies to no service', () => {
    const ctx = threeServices([{ name: 'core', serviceIds: ['svc-api', 'svc-rep'] }]);
    const namesWith = (plugins: ProjectSpecification['plugins']) => buildAppUnits({ ...ctx, specData: { ...ctx.specData, plugins } }).map((unit) => unit.name);
    expect(namesWith([])).toEqual(['core', 'web-frontend']);
    expect(namesWith([install('genara/nestjs')])).toEqual(['billing-api', 'reporting', 'web-frontend']);
  });
});

describe('buildAppGraph', () => {
  it('holds the workloads and edges of buildGraph when there are no workloads', () => {
    const ctx = threeServices([]);
    const flat = buildGraph(ctx);
    const apps = buildAppGraph(ctx);
    expect(apps.workloads.map((workload) => Object.fromEntries(Object.entries(workload).filter(([key]) => !['serviceIds', 'grouped', 'dir'].includes(key))))).toEqual(flat.workloads as never);
    expect(apps.edges).toEqual(flat.edges);
    expect(apps.warnings).toEqual([]);
  });

  it('makes a group one workload: calls inside it vanish, calls over the border go to the app under the folder of the service', () => {
    const graph = buildAppGraph(threeServices([{ name: 'core', serviceIds: ['svc-api', 'svc-rep'] }]));
    expect(graph.workloads.map((workload) => [workload.name, workload.port, workload.grouped])).toEqual([['core', 3000, true], ['web-frontend', 3001, false]]);
    expect(graph.edges.map((edge) => `${edge.from}->${edge.to}:${edge.path}`)).toEqual(['web-frontend->core:/billing-api/invoices']);
    expect(graph.workloads.find((workload) => workload.name === 'core')).toMatchObject({ serviceIds: ['svc-api', 'svc-rep'], exposed: false });
    expect(graph.workloads.find((workload) => workload.name === 'web-frontend')).toMatchObject({ exposed: true });
  });

  it('holds one workload and no edge for a group with every service', () => {
    const graph = buildAppGraph(threeServices([{ name: 'app', serviceIds: ['svc-api', 'svc-rep', 'svc-web'] }]));
    expect(graph.workloads).toHaveLength(1);
    expect(graph.workloads[0]).toMatchObject({ name: 'app', dir: 'services/app', exposed: true });
    expect(graph.edges).toEqual([]);
  });

  it('unites the secrets, files and variables of the members and refuses a variable with two values', () => {
    const variable = (id: string, name: string, kind: string, value: string, fileName?: string) => ({ ...stamps, id, name, kind, value, description: '', ...(fileName ? { fileName } : {}) });
    const link = (id: string, serviceId: string, variableId: string, overrideValue?: string) => ({ ...stamps, id, serviceId, variableId, ...(overrideValue ? { overrideValue } : {}) });
    const specExtra = {
      variables: {
        v1: variable('v1', 'DB_PASS', 'secret', ''),
        v2: variable('v2', 'PAGE_SIZE', 'plaintext', '20'),
        v3: variable('v3', 'API_KEY', 'secret', ''),
        v4: variable('v4', 'REGION', 'plaintext', 'eu'),
        v5: variable('v5', 'TLS_CERT', 'file', '', 'cert.pem'),
        v6: variable('v6', 'CA_BUNDLE', 'file', '', 'ca.pem'),
      } as never,
      variableServiceAssociations: {
        l1: link('l1', 'svc-api', 'v1'), l2: link('l2', 'svc-rep', 'v1'), l3: link('l3', 'svc-api', 'v2'), l4: link('l4', 'svc-rep', 'v2'),
        l5: link('l5', 'svc-rep', 'v3'), l6: link('l6', 'svc-api', 'v4'), l7: link('l7', 'svc-api', 'v5'), l8: link('l8', 'svc-rep', 'v6'),
      } as never,
    };
    const groups = [{ name: 'core', serviceIds: ['svc-api', 'svc-rep'] }];
    const core = buildAppGraph(threeServices(groups, specExtra)).workloads.find((workload) => workload.name === 'core')!;
    expect(core.secrets).toEqual(['API_KEY', 'DB_PASS']);
    expect(core.env).toEqual({ PAGE_SIZE: '20', REGION: 'eu' });
    expect(core.secretFiles.map((file) => file.key)).toEqual(['CA_BUNDLE', 'TLS_CERT']);
    const conflicting = threeServices(groups, { ...specExtra, variableServiceAssociations: { ...(specExtra.variableServiceAssociations as object), l4: link('l4', 'svc-rep', 'v2', '50') } as never });
    expect(buildAppGraph(conflicting).findings).toContainEqual({ severity: 'error', code: 'ERR_APP_ENV_CONFLICT', message: 'core: variable PAGE_SIZE has different values for billing-api and reporting, and an app has one environment' });
  });

  it('does not call an app only a cron job starts unreachable', () => {
    const base = threeServices([]);
    const cronApp = threeServices([], {
      services: { ...base.specData.services, 'svc-job': { ...stamps, id: 'svc-job', name: 'purger' } },
      functions: { 'p-purge': { ...stamps, id: 'p-purge', name: 'Purge', description: '', serviceId: 'svc-job' } },
      cronJobs: { 'c-1': { ...stamps, id: 'c-1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC' } },
      connections: { ...base.specData.connections, ...connectionsOf([cron('c-1'), fn('p-purge')]) },
    } as never);
    const graph = buildAppGraph(cronApp);
    expect(graph.workloads.map((workload) => workload.name)).toContain('purger');
    expect(graph.unreachable).not.toContain('purger');
  });
});

describe('mergeUses', () => {
  it('takes the highest level and names each raise', () => {
    const warnings: string[] = [];
    const merged = mergeUses('core', [
      { name: 'api', uses: [{ name: 'orders', level: 'read' }] },
      { name: 'rep', uses: [{ name: 'orders', level: 'readwrite' }, { name: 'audit', level: 'read' }] },
    ], 'database', warnings);
    expect(merged).toEqual([{ name: 'audit', level: 'read' }, { name: 'orders', level: 'readwrite' }]);
    expect(warnings).toEqual(['core: database orders is readwrite for the whole app because rep needs it, read before']);
  });

  it('names a member that would have had less', () => {
    const warnings: string[] = [];
    mergeUses('core', [{ name: 'api', uses: [{ name: 'orders', level: 'readwrite' }] }, { name: 'rep', uses: [{ name: 'orders', level: 'read' }] }], 'bucket', warnings);
    expect(warnings).toEqual(['core: bucket orders is readwrite for the whole app, rep alone would have read']);
  });
});

describe('mapToolEdges', () => {
  const app = new Map([['billing-api', 'core'], ['reporting', 'core']]);

  it('names the services of an arrow by their app and keeps an actor and a tool as they are', () => {
    const edges = mapToolEdges([
      { from: 'billing-api', fromKind: 'service', to: 'queue', toKind: 'tool', path: '*' },
      { from: 'World', fromKind: 'actor', to: 'queue', toKind: 'tool', path: '*' },
      { from: 'queue', fromKind: 'tool', to: 'reporting', toKind: 'service', path: '/refresh' },
    ], app);
    expect(edges.map((edge) => `${edge.from}->${edge.to}`)).toEqual(['core->queue', 'World->queue', 'queue->core']);
  });

  it('lists two arrows that become one only once', () => {
    const edges = mapToolEdges([
      { from: 'billing-api', fromKind: 'service', to: 'queue', toKind: 'tool', path: '*' },
      { from: 'reporting', fromKind: 'service', to: 'queue', toKind: 'tool', path: '*' },
    ], app);
    expect(edges).toHaveLength(1);
  });
});

describe('ciFileOf, inUnit, appliesToUnit and optionsFor', () => {
  it('puts the pipeline and the files of an app in its folder', () => {
    expect(ciFileOf({ dir: 'services/api' })).toBe('services/api/.gitlab-ci.yml');
    expect(inUnit({ dir: 'services/api' }, 'src/main.ts')).toBe('services/api/src/main.ts');
  });

  it('applies a plugin to an app when it applies to one of its services', () => {
    const core = { serviceIds: ['svc-api', 'svc-rep'] };
    const applies = (ids: string[]) => {
      const ctx = threeServices([]);
      return appliesToUnit({ ...ctx, specData: { ...ctx.specData, plugins: [install('genara/zod', { service: ids })] } }, 'genara/zod', core);
    };
    expect(applies(['svc-rep'])).toBe(true);
    expect(applies(['svc-web'])).toBe(false);
    expect(applies([])).toBe(false);
  });

  it('takes the options of its service for an app on its own, the ones of the project for a workload of several', () => {
    const configFor = (type: string, id: string) => ({ options: { port: type === 'service' && id === 'svc-api' ? 4000 : 0 }, rules: {} });
    const ctx = { config: { options: { port: 3000 }, rules: {} }, configFor };
    expect(optionsFor(ctx, { name: 'billing-api', dir: 'services/billing-api', serviceIds: ['svc-api'], grouped: false })).toEqual({ port: 4000 });
    expect(optionsFor(ctx, { name: 'core', dir: 'services/core', serviceIds: ['svc-api'], grouped: true })).toEqual({ port: 3000 });
  });
});

describe('collectLinks', () => {
  it('walks the arrows of tools and the events between apps, and makes a tool an actor reaches a root', () => {
    const roots = new Set<string>();
    const links = collectLinks(
      [{ from: 'web', to: 'core', path: '/x', kind: 'token' }],
      [
        { from: 'World', fromKind: 'actor', to: 'queue', toKind: 'tool', path: '*' },
        { from: 'queue', fromKind: 'tool', to: 'core', toKind: 'service', path: '*' },
      ],
      [{ from: 'billing-api', to: 'reporting' }, { from: 'billing-api', to: 'web' }],
      new Map([['billing-api', 'core'], ['reporting', 'core'], ['web', 'web']]),
      roots,
    );
    expect([...roots]).toEqual(['tool:queue']);
    expect(links.map((link) => `${link.from}->${link.to}`)).toEqual(['web->core', 'World->tool:queue', 'tool:queue->core', 'core->web']);
  });
});


describe('buildDatabaseFiles', () => {
  const sqliteManifest = { id: 'genara/sqlite', contributes: { options: [{ key: 'groups', label: 'Files', kind: 'groups', of: 'databases', default: [], maxGroups: 5 }] } };
  const database = (name: string, engine = 'postgresql') => ({ ...stamps, name, engine });
  const filesOf = (groups: unknown[], databases: Record<string, unknown> = { d1: database('orders'), d2: database('users'), d3: database('events', 'mongodb') }, kind?: 'collection') => {
    const configuration = { options: { groups }, rules: {} };
    const ctx = threeServices([], { databases, connections: {}, tables: {}, functions: {}, plugins: [install('genara/sqlite', { database: Object.keys(databases) }, { configuration })] } as never);
    const plugins = { ...ctx.plugins, get: (id: string) => (id === 'genara/sqlite' ? ({ id, manifest: sqliteManifest } as never) : undefined) };
    return buildDatabaseFiles({ specData: ctx.specData, plugins }, 'genara/sqlite', kind);
  };

  it('gives every relational database a file of its own without groups and skips the document database', () => {
    expect(filesOf([]).map((file) => [file.name, file.members])).toEqual([['orders', ['orders']], ['users', ['users']]]);
  });

  it('puts the databases of a group into one file and leaves the others alone', () => {
    expect(filesOf([{ name: 'main', databaseIds: ['d1'] }]).map((file) => [file.name, file.databaseIds])).toEqual([['main', ['d1']], ['users', ['d2']]]);
    expect(filesOf([{ name: 'all', databaseIds: ['d1', 'd2'] }]).map((file) => [file.name, file.members])).toEqual([['all', ['orders', 'users']]]);
  });

  it('drops an id the spec lost and a group left empty', () => {
    expect(filesOf([{ name: 'gone', databaseIds: ['d8'] }, { name: 'main', databaseIds: ['d1', 'd9'] }]).map((file) => [file.name, file.databaseIds])).toEqual([['main', ['d1']], ['users', ['d2']]]);
  });

  it('refuses a group named like a database that is in no group', () => {
    expect(() => filesOf([{ name: 'users', databaseIds: ['d1'] }])).toThrow('Two database files would be named "users"');
  });

  it('ignores a group of services', () => {
    expect(filesOf([{ name: 'core', serviceIds: ['svc-api'] }]).map((file) => file.name)).toEqual(['orders', 'users']);
  });

  it('names a service once per file, at the highest level any of its databases grants', () => {
    const spec = withDatabase(withDatabase(withDatabase(structuredClone(MINI_SPEC), 'svc-api', 'orders', 'read'), 'svc-api', 'users'), 'svc-api', 'audit', 'read');
    const databaseIds = ['db-orders', 'db-users', 'db-audit'];
    const configuration = { options: { groups: [{ name: 'shop', databaseIds }] }, rules: {} };
    const specData: ProjectSpecification = { ...spec, plugins: [install('genara/sqlite', { database: databaseIds }, { configuration })] };
    const plugins = { has: () => false, all: () => [], get: (id: string) => (id === 'genara/sqlite' ? ({ id, manifest: sqliteManifest } as never) : undefined) };
    expect(buildDatabaseFiles({ specData, plugins }, 'genara/sqlite')).toEqual([
      { name: 'shop', databaseIds: ['db-orders', 'db-users', 'db-audit'], members: ['audit', 'orders', 'users'], services: [{ serviceId: 'svc-api', name: 'billing-api', level: 'readwrite' }] },
    ]);
  });

  it('groups the document databases when asked for that kind', () => {
    const databases = { d1: database('orders'), d3: database('events', 'mongodb'), d4: database('audit', 'mongodb') };
    expect(filesOf([{ name: 'docs', databaseIds: ['d3', 'd4', 'd1'] }], databases, 'collection').map((file) => [file.name, file.members])).toEqual([['docs', ['audit', 'events']]]);
  });
});

describe('mergeDatabaseFiles', () => {
  const resource = (id: string, name: string, services: { serviceId: string; name: string; level: 'read' | 'readwrite' }[]) => ({ id, name, kind: 'relational' as const, engine: 'postgresql' as const, services });
  const api = { serviceId: 's1', name: 'api', level: 'readwrite' as const };
  const web = { serviceId: 's2', name: 'web', level: 'read' as const };
  const graph = {
    databases: [resource('d1', 'orders', [api]), resource('d2', 'users', [web]), resource('d3', 'audit', [web])],
    workloads: [
      { name: 'api', databases: [{ name: 'orders', level: 'readwrite' as const, engine: 'postgresql' as const }] },
      { name: 'web', databases: [{ name: 'orders', level: 'read' as const }, { name: 'users', level: 'readwrite' as const }, { name: 'audit', level: 'read' as const }] },
    ],
  };
  const shop = { name: 'shop', databaseIds: ['d1', 'd2'], members: ['orders', 'users'], services: [api, { ...web, level: 'readwrite' as const }] };

  it('makes a group one database and keeps a database in no group', () => {
    const merged = mergeDatabaseFiles(graph, [shop]);
    expect(merged.databases.map((database) => [database.id, database.name, database.services.map((member) => member.name)])).toEqual([
      ['d3', 'audit', ['web']],
      ['d1', 'shop', ['api', 'web']],
    ]);
  });

  it('names every raise a group brings in the warnings of the graph', () => {
    expect(mergeDatabaseFiles({ ...graph, warnings: ['before'] }, [shop]).warnings).toEqual([
      'before',
      'api: database group shop gives it readwrite on users too, which its connections do not reach',
      'web: database orders is readwrite through the group shop, read alone',
    ]);
    expect('warnings' in mergeDatabaseFiles(graph, [shop])).toBe(false);
  });

  it('turns the uses of the members into one use at the highest level', () => {
    const merged = mergeDatabaseFiles(graph, [shop]);
    expect(merged.workloads.map((workload) => workload.databases)).toEqual([
      [{ name: 'shop', level: 'readwrite', engine: 'postgresql' }],
      [{ name: 'audit', level: 'read' }, { name: 'shop', level: 'readwrite' }],
    ]);
  });

  it('only sorts without files', () => {
    const merged = mergeDatabaseFiles(graph, []);
    expect(merged.databases.map((database) => database.name)).toEqual(['audit', 'orders', 'users']);
    expect(merged.workloads[1]!.databases.map((use) => use.name)).toEqual(['audit', 'orders', 'users']);
  });
});

describe('database members by app', () => {
  // billing-api writes orders, mail-api reads it; both run in the group core.
  const buildContext = (): PluginContext => {
    const at = '2026-01-01T00:00:00.000Z';
    const base = structuredClone(MINI_SPEC) as unknown as Record<string, Record<string, unknown>>;
    base.services!['svc-mail'] = { createdAt: at, updatedAt: at, id: 'svc-mail', name: 'mail-api' };
    base.endpoints!['e-mail'] = { createdAt: at, updatedAt: at, id: 'e-mail', name: 'send', method: 'POST', path: '/mails', serviceId: 'svc-mail' };
    const spec = withDatabase(withDatabase(base as unknown as ProjectSpecification, 'svc-api', 'orders'), 'svc-mail', 'orders', 'read');
    const specData = {
      ...spec,
      workloads: workloadsOf([{ name: 'core', serviceIds: ['svc-api', 'svc-mail'] }]),
      plugins: [install('genara/nestjs', { service: ['svc-api', 'svc-mail'] })],
    } as unknown as ProjectSpecification;
    const nestjs = { id: 'genara/nestjs', version: '0.7.0', manifest: nestjsManifest };
    return {
      specData,
      config: { options: {}, rules: {} },
      configFor: () => ({ options: {}, rules: {} }),
      plugins: { has: (id: string) => id === 'genara/databases', get: (id: string) => (id === 'genara/nestjs' ? (nestjs as never) : undefined), all: () => [] },
      workspace: {} as PluginContext['workspace'],
      spec: {} as PluginContext['spec'],
      log: () => {},
    } as unknown as PluginContext;
  };

  it('names the members of a database by their app, one entry at the highest level', () => {
    const graph = buildAppGraph(buildContext());
    expect(graph.databases.map((database) => [database.name, database.services])).toEqual([['orders', [{ serviceId: 'svc-api', name: 'core', level: 'readwrite' }]]]);
    expect(graph.warnings).toContain('core: database orders is readwrite for the whole app, mail-api alone would have read');
  });

  it('names the members of a database file by their app too', () => {
    const ctx = buildContext();
    const graph = buildAppGraph(ctx);
    const file = { name: 'shop', databaseIds: ['db-orders'], members: ['orders'], services: [{ serviceId: 'svc-mail', name: 'mail-api', level: 'read' as const }, { serviceId: 'svc-api', name: 'billing-api', level: 'readwrite' as const }] };
    expect(mergeDatabaseFiles(graph, [file]).databases.map((database) => [database.name, database.services])).toEqual([['shop', [{ serviceId: 'svc-mail', name: 'core', level: 'readwrite' }]]]);
  });
});
