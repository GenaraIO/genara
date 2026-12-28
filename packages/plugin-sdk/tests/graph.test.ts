import { describe, expect, it } from 'bun:test';
import type { ElementRef, ProjectSpecification } from '@genara-io/model';
import type { PluginContext } from '../src/context.js';
import { buildGraph } from '../src/graph.js';
import { actor, ACTORS, connectionsOf, cron, ep, ev, fn } from './fixtures/spec-helpers.js';

const now = new Date('2026-01-01T00:00:00.000Z');

function ctxWith(specData: Partial<ProjectSpecification>): PluginContext {
  return {
    specData: { name: 'p', slug: 'p', ...specData } as ProjectSpecification,
    config: { options: {}, rules: {} },
    configFor: () => ({ options: {}, rules: {} }),
    plugins: { has: () => false, get: () => undefined, all: () => [] },
    workspace: {} as PluginContext['workspace'],
    spec: {} as PluginContext['spec'],
    log: () => {},
  };
}

/**
 * web-frontend -> billing-api (POST /invoices). web-frontend has its own endpoint (index) so it
 * counts as a graph root on its own — otherwise, calling nothing and being called by nothing,
 * it would show up as an unrelated WARN_SERVICE_UNREACHABLE in every test here.
 */
function twoServiceSpec(overrides: Partial<ProjectSpecification> = {}): ProjectSpecification {
  return {
    name: 'p',
    slug: 'p',
    services: {
      'svc-web': { id: 'svc-web', name: 'web-frontend', createdAt: now, updatedAt: now },
      'svc-api': { id: 'svc-api', name: 'billing-api', createdAt: now, updatedAt: now },
    },
    endpoints: {
      'e-1': {
        id: 'e-1',
        name: 'createInvoice',
        method: 'POST',
        path: '/invoices',
        serviceId: 'svc-api',
        createdAt: now,
        updatedAt: now,
      },
      'e-web': {
        id: 'e-web',
        name: 'index',
        method: 'GET',
        path: '/',
        serviceId: 'svc-web',
        createdAt: now,
        updatedAt: now,
      },
    },
    functions: {},
    actors: ACTORS,
    connections: {},
    flows: {},
    variables: {},
    variableServiceAssociations: {},
    ...overrides,
  } as ProjectSpecification;
}

describe('buildGraph', () => {
  it('produces a service-to-service edge for a connection between their endpoints', () => {
    const specData = twoServiceSpec({ connections: connectionsOf([ep('e-web'), ep('e-1')]) });

    const graph = buildGraph(ctxWith(specData));

    expect(graph.findings).toEqual([]);
    expect(graph.edges).toEqual([{ from: 'web-frontend', to: 'billing-api', path: '/invoices', kind: 'token' }]);
    // Called by another service, so not a graph root.
    expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(false);
  });

  it('merges calls of one service into one edge and orders edges stably', () => {
    const specData = twoServiceSpec({
      functions: { 'f-web': { name: 'render', description: '', serviceId: 'svc-web' } },
      connections: connectionsOf([actor('world'), ep('e-web')], [ep('e-web'), ep('e-1')], [fn('f-web'), ep('e-1')]),
    });

    expect(buildGraph(ctxWith(specData)).edges).toEqual([
      { from: 'web-frontend', to: 'billing-api', path: '/invoices', kind: 'token' },
      { from: 'World', to: 'web-frontend', path: '/', kind: 'token', external: true },
    ]);
  });

  it('accepts World as a caller without raising ERR_EDGE_ACTOR_UNKNOWN, and keeps its callee exposed', () => {
    const graph = buildGraph(ctxWith(twoServiceSpec({ connections: connectionsOf([actor('world'), ep('e-1')]) })));

    expect(graph.findings.some((f) => f.code === 'ERR_EDGE_ACTOR_UNKNOWN')).toBe(false);
    expect(graph.edges).toEqual([{ from: 'World', to: 'billing-api', path: '/invoices', kind: 'token', external: true }]);
    // World doesn't disqualify billing-api from being exposed: it is outside the mesh, unlike a service.
    expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(true);
    expect(graph.unreachable).toEqual([]);
  });

  it('names a public actor by its name in the spec', () => {
    const specData = twoServiceSpec({
      actors: { ...ACTORS, world: { name: 'Internet', identity: { kind: 'public' } } },
      connections: connectionsOf([actor('world'), ep('e-1')]),
    });
    expect(buildGraph(ctxWith(specData)).edges.map((edge) => edge.from)).toEqual(['Internet']);
  });

  it('a role or signed-in caller is no network edge and no unknown actor', () => {
    for (const id of ['admin', 'signed']) {
      const graph = buildGraph(ctxWith(twoServiceSpec({ connections: connectionsOf([actor(id), ep('e-1')]) })));

      expect(graph.edges).toEqual([]);
      expect(graph.findings.some((f) => f.code === 'ERR_EDGE_ACTOR_UNKNOWN')).toBe(false);
      expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(true);
    }
  });

  it('a connection to an endpoint that is gone is no edge', () => {
    const graph = buildGraph(ctxWith(twoServiceSpec({ connections: connectionsOf([ep('e-web'), ep('e-missing')]) })));
    expect(graph.edges).toEqual([]);
  });

  it('makes a service whose function an actor calls an entry point', () => {
    const base = twoServiceSpec();
    const specData = {
      ...base,
      services: { ...base.services, 'svc-job': { id: 'svc-job', name: 'worker', createdAt: now, updatedAt: now } },
      functions: { 'f-run': { name: 'run', description: '', serviceId: 'svc-job' } },
      connections: connectionsOf([actor('admin'), fn('f-run')]),
    } as ProjectSpecification;
    const graph = buildGraph(ctxWith(specData));
    expect(graph.workloads.find((w) => w.name === 'worker')?.exposed).toBe(true);
    expect(graph.unreachable).not.toContain('worker');
  });
});

describe('buildGraph, file variables', () => {
  const withVariables = (): ProjectSpecification =>
    twoServiceSpec({
      variables: {
        'v-key': { id: 'v-key', name: 'API_KEY', kind: 'secret', value: '', createdAt: now, updatedAt: now },
        'v-file': { id: 'v-file', name: 'APP_KEY_PATH', kind: 'file', fileName: 'private_key', value: '', createdAt: now, updatedAt: now },
        'v-log': { id: 'v-log', name: 'LOG_LEVEL', kind: 'plaintext', value: 'info', createdAt: now, updatedAt: now },
      },
      variableServiceAssociations: {
        'a-1': { id: 'a-1', serviceId: 'svc-api', variableId: 'v-key', createdAt: now, updatedAt: now },
        'a-2': { id: 'a-2', serviceId: 'svc-api', variableId: 'v-file', createdAt: now, updatedAt: now },
        'a-3': { id: 'a-3', serviceId: 'svc-api', variableId: 'v-log', createdAt: now, updatedAt: now },
        'a-4': { id: 'a-4', serviceId: 'svc-web', variableId: 'v-log', createdAt: now, updatedAt: now },
        'a-5': { id: 'a-5', serviceId: 'svc-api', variableId: 'v-file', createdAt: now, updatedAt: now },
      },
    } as Partial<ProjectSpecification>);

  it('puts a file in secretFiles with its mount path, and in neither secrets nor env', () => {
    const api = buildGraph(ctxWith(withVariables())).workloads.find((workload) => workload.name === 'billing-api')!;

    expect(api.secretFiles).toEqual([{ key: 'APP_KEY_PATH', fileName: 'private_key', path: '/etc/billing-api-secrets/private_key' }]);
    expect(api.secrets).toEqual(['API_KEY']);
    expect(api.env).toEqual({ LOG_LEVEL: 'info' });
  });

  it('gives a service without a file an empty list', () => {
    const web = buildGraph(ctxWith(withVariables())).workloads.find((workload) => workload.name === 'web-frontend')!;
    expect(web.secretFiles).toEqual([]);
  });
});


describe('buildGraph, cron-only workloads', () => {
  const cronSpec = (events: boolean, withFunction = true): ProjectSpecification => {
    const base = twoServiceSpec();
    return {
      ...base,
      services: { ...base.services, 'svc-job': { id: 'svc-job', name: 'purger', createdAt: now, updatedAt: now } },
      functions: withFunction ? { 'p-purge': { id: 'p-purge', name: 'Purge', description: '', serviceId: 'svc-job', createdAt: now, updatedAt: now } } : {},
      cronJobs: { 'c-1': { id: 'c-1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC', createdAt: now, updatedAt: now } },
      events: { 'e-ev': { name: 'started' } },
      connections: connectionsOf([cron('c-1'), fn('p-purge')], ...(events ? [[ev('e-ev'), fn('p-purge')] as [ElementRef, ElementRef]] : [])),
    } as unknown as ProjectSpecification;
  };
  const cronOnly = (spec: ProjectSpecification) => buildGraph(ctxWith(spec)).workloads.find((w) => w.name === 'purger')?.cronOnly;

  it('marks a service only a cron job starts, with no endpoint and no event for it', () => {
    expect(cronOnly(cronSpec(false))).toBe(true);
  });

  it('does not call a service the clock starts unreachable', () => {
    expect(buildGraph(ctxWith(cronSpec(false))).unreachable).not.toContain('purger');
    expect(buildGraph(ctxWith(cronSpec(false, false))).unreachable).toContain('purger');
  });

  it('keeps a service that receives an event or has no cron function running', () => {
    expect(cronOnly(cronSpec(true))).toBe(false);
    expect(cronOnly(cronSpec(false, false))).toBe(false);
    expect(buildGraph(ctxWith(cronSpec(false))).workloads.find((w) => w.name === 'billing-api')?.cronOnly).toBe(false);
  });
});
