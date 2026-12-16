import { describe, it, expect } from 'bun:test';

import * as api from '../src/index';
import type { Backend } from './support';

// Every function in api.ts is one path plus one verb. That path IS the contract.
// A typo here is a 404 the user sees as "not found" with no hint where it came from, and no type catches it.
// So this table asserts the pair for each function against a backend that only records.
type Call = { method: string; path: string; body?: unknown };

const recorder = () => {
  const calls: Call[] = [];
  const backend: Backend = {
    apiBase: 'https://app.genara.io',
    request: async <T,>(method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body });
      return [] as unknown as T;
    },
  } as unknown as Backend;
  return { backend, calls };
};

const P = 'proj-1';
const S = 'svc-1';

const cases: [string, (b: Backend) => unknown, Call][] = [
  [
    'listProjects',
    (b) => api.listProjects(b),
    { method: 'GET', path: '/?page=1&limit=100' },
  ],
  [
    'searchProject',
    (b) => api.searchProject(b, P, 'a b'),
    { method: 'GET', path: `/${P}/search?q=a%20b` },
  ],
  [
    'listPredefinedDataTypes',
    (b) => api.listPredefinedDataTypes(b),
    { method: 'GET', path: '/predefined-data-types' },
  ],

  ['listServices', (b) => api.listServices(b, P), { method: 'GET', path: `/${P}/services` }],
  [
    'createService',
    (b) => api.createService(b, P, { name: 'api' } as never),
    { method: 'POST', path: `/${P}/services`, body: { name: 'api' } },
  ],
  [
    'updateService',
    (b) => api.updateService(b, P, S, { name: 'api2' } as never),
    { method: 'PATCH', path: `/${P}/services/${S}`, body: { name: 'api2' } },
  ],
  [
    'canDeleteService',
    (b) => api.canDeleteService(b, P, S),
    { method: 'GET', path: `/${P}/services/${S}/can-delete` },
  ],
  [
    'deleteService',
    (b) => api.deleteService(b, P, S),
    { method: 'DELETE', path: `/${P}/services/${S}` },
  ],

  ['listDataTypes', (b) => api.listDataTypes(b, P), { method: 'GET', path: `/${P}/data-types` }],
  ['listTables', (b) => api.listTables(b, P), { method: 'GET', path: `/${P}/tables` }],
  ['listTableDesignHints', (b) => api.listTableDesignHints(b, P), { method: 'GET', path: `/${P}/tables/design-hints` }],
  [
    'createTable',
    (b) => api.createTable(b, P, { databaseId: 'd-1', name: 'orders', columns: [], foreignKeys: [] }),
    { method: 'POST', path: `/${P}/tables`, body: { databaseId: 'd-1', name: 'orders', columns: [], foreignKeys: [] } },
  ],
  ['listResources', (b) => api.listResources(b, P, 'databases'), { method: 'GET', path: `/${P}/databases` }],
  [
    'createResource with a kind',
    (b) => api.createResource(b, P, 'databases', { name: 'shop', kind: 'collection' }),
    { method: 'POST', path: `/${P}/databases`, body: { name: 'shop', kind: 'collection' } },
  ],
  ['deleteResource', (b) => api.deleteResource(b, P, 'databases', 'd-1'), { method: 'DELETE', path: `/${P}/databases/d-1` }],
  [
    'replaceTable',
    (b) => api.replaceTable(b, P, 't-1', { name: 'orders', columns: [], foreignKeys: [] }),
    { method: 'PUT', path: `/${P}/tables/t-1`, body: { name: 'orders', columns: [], foreignKeys: [] } },
  ],
  ['deleteTable', (b) => api.deleteTable(b, P, 't-1'), { method: 'DELETE', path: `/${P}/tables/t-1` }],
  ['listEnums', (b) => api.listEnums(b, P), { method: 'GET', path: `/${P}/enums` }],
  [
    'createEnum',
    (b) => api.createEnum(b, P, { name: 'Kind', kind: 'string', members: [{ name: 'Login', value: 'login' }] }),
    { method: 'POST', path: `/${P}/enums`, body: { name: 'Kind', kind: 'string', members: [{ name: 'Login', value: 'login' }] } },
  ],
  [
    'updateEnum',
    (b) => api.updateEnum(b, P, 'e-1', { name: 'Kind2' }),
    { method: 'PATCH', path: `/${P}/enums/e-1`, body: { name: 'Kind2' } },
  ],
  ['canDeleteEnum', (b) => api.canDeleteEnum(b, P, 'e-1'), { method: 'GET', path: `/${P}/enums/e-1/can-delete` }],
  ['deleteEnum', (b) => api.deleteEnum(b, P, 'e-1'), { method: 'DELETE', path: `/${P}/enums/e-1` }],
  [
    'createDataType',
    (b) => api.createDataType(b, P, { name: 'User' } as never),
    { method: 'POST', path: `/${P}/data-types`, body: { name: 'User' } },
  ],
  [
    'updateDataType',
    (b) => api.updateDataType(b, P, 'dt-1', { name: 'U2' } as never),
    { method: 'PATCH', path: `/${P}/data-types/dt-1`, body: { name: 'U2' } },
  ],
  [
    'canDeleteDataType',
    (b) => api.canDeleteDataType(b, P, 'dt-1'),
    { method: 'GET', path: `/${P}/data-types/dt-1/can-delete` },
  ],
  [
    'deleteDataType',
    (b) => api.deleteDataType(b, P, 'dt-1'),
    { method: 'DELETE', path: `/${P}/data-types/dt-1` },
  ],

  [
    'listEndpoints',
    (b) => api.listEndpoints(b, P, S),
    { method: 'GET', path: `/${P}/services/${S}/endpoints` },
  ],
  [
    'createEndpoint',
    (b) => api.createEndpoint(b, P, S, { path: '/x' } as never),
    { method: 'POST', path: `/${P}/services/${S}/endpoints`, body: { path: '/x' } },
  ],
  [
    'updateEndpoint',
    (b) => api.updateEndpoint(b, P, S, 'ep-1', { path: '/y' } as never),
    { method: 'PATCH', path: `/${P}/services/${S}/endpoints/ep-1`, body: { path: '/y' } },
  ],
  [
    'canDeleteEndpoint',
    (b) => api.canDeleteEndpoint(b, P, S, 'ep-1'),
    { method: 'GET', path: `/${P}/services/${S}/endpoints/ep-1/can-delete` },
  ],
  [
    'deleteEndpoint',
    (b) => api.deleteEndpoint(b, P, S, 'ep-1'),
    { method: 'DELETE', path: `/${P}/services/${S}/endpoints/ep-1` },
  ],

  [
    'listEnvironmentVariables',
    (b) => api.listEnvironmentVariables(b, P),
    { method: 'GET', path: `/${P}/variables` },
  ],
  [
    'createEnvironmentVariable',
    (b) => api.createEnvironmentVariable(b, P, { key: 'A' } as never),
    { method: 'POST', path: `/${P}/variables`, body: { key: 'A' } },
  ],
  [
    'updateEnvironmentVariable',
    (b) => api.updateEnvironmentVariable(b, P, 'var-1', { key: 'B' } as never),
    { method: 'PATCH', path: `/${P}/variables/var-1`, body: { key: 'B' } },
  ],
  [
    'deleteEnvironmentVariable',
    (b) => api.deleteEnvironmentVariable(b, P, 'var-1'),
    { method: 'DELETE', path: `/${P}/variables/var-1` },
  ],
  ['listPlugins', (b) => api.listPlugins(b, P), { method: 'GET', path: `/${P}/plugins` }],
  [
    'updatePlugin',
    (b) => api.updatePlugin(b, P, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/nestjs-service', { enabled: true }),
    { method: 'PATCH', path: `/${P}/plugins/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/nestjs-service`, body: { enabled: true } },
  ],
  [
    'removePlugin',
    (b) => api.removePlugin(b, P, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/nestjs-service'),
    { method: 'DELETE', path: `/${P}/plugins/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/nestjs-service` },
  ],
  ['listWorkflows', (b) => api.listWorkflows(b, P), { method: 'GET', path: `/${P}/workflows` }],
  ['getWorkflow', (b) => api.getWorkflow(b, P, 'wf-1'), { method: 'GET', path: `/${P}/workflows/wf-1` }],
  [
    'getWorkflowPalette',
    (b) => api.getWorkflowPalette(b, P),
    { method: 'GET', path: `/${P}/workflows/palette` },
  ],
  [
    'listServiceDependencies',
    (b) => api.listServiceDependencies(b, P),
    { method: 'GET', path: `/${P}/workflows/service-dependencies` },
  ],
  [
    'createWorkflow',
    (b) => api.createWorkflow(b, P, { name: 'Login' }),
    { method: 'POST', path: `/${P}/workflows`, body: { name: 'Login' } },
  ],
  [
    'updateWorkflow',
    (b) => api.updateWorkflow(b, P, 'wf-1', { name: 'Login 2' }),
    { method: 'PATCH', path: `/${P}/workflows/wf-1`, body: { name: 'Login 2' } },
  ],
  ['deleteWorkflow', (b) => api.deleteWorkflow(b, P, 'wf-1'), { method: 'DELETE', path: `/${P}/workflows/wf-1` }],
  [
    'loadWorkflowCanvas',
    (b) => api.loadWorkflowCanvas(b, P, 'wf-1'),
    { method: 'GET', path: `/${P}/workflows/wf-1/canvas` },
  ],
  [
    'storeWorkflowCanvas',
    (b) => api.storeWorkflowCanvas(b, P, 'wf-1', { elements: { a: {} }, connectors: {} }, 3),
    { method: 'PUT', path: `/${P}/workflows/wf-1/canvas`, body: { elements: { a: {} }, connectors: {}, version: 3 } },
  ],
  ['listEvents', (b) => api.listEvents(b, P), { method: 'GET', path: `/${P}/events` }],
  [
    'createEvent',
    (b) => api.createEvent(b, P, { name: 'user.deleted', payloadDataTypeId: 'dt-1' }),
    { method: 'POST', path: `/${P}/events`, body: { name: 'user.deleted', payloadDataTypeId: 'dt-1' } },
  ],
  [
    'updateEvent',
    (b) => api.updateEvent(b, P, 'ev-1', { description: 'd' }),
    { method: 'PATCH', path: `/${P}/events/ev-1`, body: { description: 'd' } },
  ],
  ['canDeleteEvent', (b) => api.canDeleteEvent(b, P, 'ev-1'), { method: 'GET', path: `/${P}/events/ev-1/can-delete` }],
  ['deleteEvent', (b) => api.deleteEvent(b, P, 'ev-1'), { method: 'DELETE', path: `/${P}/events/ev-1` }],
  ['listProcesses', (b) => api.listProcesses(b, P, { serviceId: S }), { method: 'GET', path: `/${P}/services/${S}/processes` }],
  ['listProjectProcesses', (b) => api.listProjectProcesses(b, P), { method: 'GET', path: `/${P}/processes` }],
  [
    'createProcess',
    (b) => api.createProcess(b, P, { serviceId: S }, { name: 'n', description: 'd' }),
    { method: 'POST', path: `/${P}/services/${S}/processes`, body: { name: 'n', description: 'd' } },
  ],
  [
    'updateProcess',
    (b) => api.updateProcess(b, P, { serviceId: S }, 'pr-1', { name: 'm' }),
    { method: 'PATCH', path: `/${P}/services/${S}/processes/pr-1`, body: { name: 'm' } },
  ],
  [
    'canDeleteProcess',
    (b) => api.canDeleteProcess(b, P, { serviceId: S }, 'pr-1'),
    { method: 'GET', path: `/${P}/services/${S}/processes/pr-1/can-delete` },
  ],
  [
    'deleteProcess',
    (b) => api.deleteProcess(b, P, { serviceId: S }, 'pr-1'),
    { method: 'DELETE', path: `/${P}/services/${S}/processes/pr-1` },
  ],
  ['listCronJobs', (b) => api.listCronJobs(b, P), { method: 'GET', path: `/${P}/cron-jobs` }],
  ['createCronJob', (b) => api.createCronJob(b, P, { name: 'janitor', schedule: '30 3 * * *' }), { method: 'POST', path: `/${P}/cron-jobs`, body: { name: 'janitor', schedule: '30 3 * * *' } }],
  ['updateProject', (b) => api.updateProject(b, P, { name: 'Shop', description: 'Orders' }), { method: 'PATCH', path: `/${P}`, body: { name: 'Shop', description: 'Orders' } }],
  ['updateCronJob', (b) => api.updateCronJob(b, P, 'j-1', { name: 'sweeper' }), { method: 'PATCH', path: `/${P}/cron-jobs/j-1`, body: { name: 'sweeper' } }],
  ['canDeleteCronJob', (b) => api.canDeleteCronJob(b, P, 'j-1'), { method: 'GET', path: `/${P}/cron-jobs/j-1/can-delete` }],
  ['deleteCronJob', (b) => api.deleteCronJob(b, P, 'j-1'), { method: 'DELETE', path: `/${P}/cron-jobs/j-1` }],
];

describe('api paths', () => {
  it.each(cases)('%s asks the backend for the right thing', async (_name, call, expected) => {
    const { backend, calls } = recorder();

    await call(backend);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe(expected.method);
    expect(calls[0]!.path).toBe(expected.path);
    if (expected.body !== undefined) expect(calls[0]!.body).toEqual(expected.body);
  });

  it('deleteService with cascade checks first and sends the plan hash of that check', async () => {
    const calls: Call[] = [];
    const backend = {
      apiBase: 'https://app.genara.io',
      request: async <T,>(method: string, path: string) => {
        calls.push({ method, path });
        return (method === 'GET' ? { canDelete: false, planHash: 'ab'.repeat(32), references: [] } : { success: true }) as unknown as T;
      },
    } as unknown as Backend;

    await api.deleteService(backend, P, S, true);

    expect(calls).toEqual([
      { method: 'GET', path: `/${P}/services/${S}/can-delete` },
      { method: 'DELETE', path: `/${P}/services/${S}?cascade=true&plan=${'ab'.repeat(32)}` },
    ]);
  });

  it('deleteService with cascade sends nothing when the check names no plan hash', async () => {
    const { backend, calls } = recorder();

    await expect(api.deleteService(backend, P, S, true)).rejects.toThrow('no plan hash');

    expect(calls.map((call) => call.method)).toEqual(['GET']);
  });

  // The query is user input and lands in a URL: a space or an ampersand must not end the
  // parameter early.
  it('encodes a search query that carries url characters', async () => {
    const { backend, calls } = recorder();

    await api.searchProject(backend, P, 'a&b=c');

    expect(calls[0]!.path).toBe(`/${P}/search?q=a%26b%3Dc`);
  });
});

// getProject deliberately does NOT call `GET /:projectId`. That Nest path carries PATCH and DELETE too.
// project-service's actor allowlist matches the PATH, not the method.
// mcp-server is left out of it, so a project cannot be changed or deleted from here.
// It filters the list instead, and that detour is worth pinning.
describe('getProject', () => {
  const listing = (projects: unknown[]) => {
    const calls: Call[] = [];
    const backend = {
      apiBase: 'https://app.genara.io',
      request: async <T,>(method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body });
        return { data: projects, total: projects.length } as unknown as T;
      },
    } as unknown as Backend;
    return { backend, calls };
  };

  it('finds a project by id, over the list route', async () => {
    const { backend, calls } = listing([{ id: 'p-1', slug: 'alpha' }]);

    await expect(api.getProject(backend, 'p-1')).resolves.toMatchObject({ id: 'p-1' });
    expect(calls[0]!.path).toBe('/?page=1&limit=100');
  });

  it('finds it by slug too, because that is what a human types', async () => {
    const { backend } = listing([{ id: 'p-1', slug: 'alpha' }]);

    await expect(api.getProject(backend, 'alpha')).resolves.toMatchObject({ id: 'p-1' });
  });

  // The message points at the tool that lists the ids -- an agent can act on that.
  it('answers 404 with the way out when nothing matches', async () => {
    const { backend } = listing([{ id: 'p-1', slug: 'alpha' }]);

    await expect(api.getProject(backend, 'missing')).rejects.toThrow('list_projects');
  });
});
