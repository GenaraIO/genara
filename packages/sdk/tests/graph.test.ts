import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';
import type { PluginContext } from '../src/context.js';
import { buildGraph } from '../src/graph.js';

const now = new Date('2026-01-01T00:00:00.000Z');

function ctxWith(specData: Partial<ProjectSpecification>): PluginContext {
  return {
    specData: { name: 'p', slug: 'p', ...specData } as ProjectSpecification,
    config: { options: {}, rules: {} },
    serviceConfig: {},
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
    accessControlAllowList: {},
    variables: {},
    variableServiceAssociations: {},
    ...overrides,
  } as ProjectSpecification;
}

describe('buildGraph', () => {
  it('produces a service-to-service edge for a SERVICE actor entry', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-1': {
          endpointId: 'e-1',
          actorType: 'SERVICE',
          actorRef: 'svc-web',
          allowed: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.findings).toEqual([]);
    expect(graph.edges).toEqual([
      { from: 'web-frontend', to: 'billing-api', path: '/invoices', kind: 'token' },
    ]);
    // Called by another service, so not a graph root.
    expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(false);
  });

  it('merges duplicate entries into one edge and orders edges stably', () => {
    const entry = (endpointId: string, actorType: string, actorRef: string) => ({
      endpointId,
      actorType,
      actorRef,
      allowed: true,
      createdAt: now,
      updatedAt: now,
    });
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-3': entry('e-web', 'NAMED_ACTOR', 'World'),
        'acl-1': entry('e-1', 'SERVICE', 'svc-web'),
        'acl-2': entry('e-1', 'SERVICE', 'svc-web'),
      },
    } as any);

    expect(buildGraph(ctxWith(specData)).edges).toEqual([
      { from: 'web-frontend', to: 'billing-api', path: '/invoices', kind: 'token' },
      { from: 'World', to: 'web-frontend', path: '/', kind: 'token', external: true },
    ]);
  });

  it('accepts a NAMED_ACTOR entry (e.g. "World") without raising ERR_EDGE_ACTOR_UNKNOWN', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-world': {
          endpointId: 'e-1',
          actorType: 'NAMED_ACTOR',
          actorRef: 'World',
          allowed: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.findings.some((f) => f.code === 'ERR_EDGE_ACTOR_UNKNOWN')).toBe(false);
    expect(graph.edges).toEqual([
      { from: 'World', to: 'billing-api', path: '/invoices', kind: 'token', external: true },
    ]);
  });

  it('a service reachable only via a NAMED_ACTOR entry is still exposed (public entry point)', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-world': {
          endpointId: 'e-1',
          actorType: 'NAMED_ACTOR',
          actorRef: 'World',
          allowed: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    // "World" doesn't disqualify billing-api from being exposed — a named-actor caller IS
    // outside the mesh, unlike a service call, which is what `exposed` actually distinguishes.
    expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(true);
    expect(graph.unreachable).toEqual([]);
  });

  it('a ROLE entry is no network edge and no unknown actor', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-role': { endpointId: 'e-1', actorType: 'ROLE', actorRef: 'admin', allowed: true, createdAt: now, updatedAt: now },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.edges).toEqual([]);
    expect(graph.findings.some((f) => f.code === 'ERR_EDGE_ACTOR_UNKNOWN')).toBe(false);
    expect(graph.workloads.find((w) => w.name === 'billing-api')?.exposed).toBe(true);
  });

  it('an AUTHENTICATED entry is no network edge and no unknown actor', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-any': { endpointId: 'e-1', actorType: 'AUTHENTICATED', actorRef: '*', allowed: true, createdAt: now, updatedAt: now },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.edges).toEqual([]);
    expect(graph.findings.some((f) => f.code === 'ERR_EDGE_ACTOR_UNKNOWN')).toBe(false);
  });

  it('denied entries produce no edge, of either actor kind', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-1': {
          endpointId: 'e-1',
          actorType: 'SERVICE',
          actorRef: 'svc-web',
          allowed: false,
          createdAt: now,
          updatedAt: now,
        },
        'acl-2': {
          endpointId: 'e-1',
          actorType: 'NAMED_ACTOR',
          actorRef: 'World',
          allowed: false,
          createdAt: now,
          updatedAt: now,
        },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.edges).toEqual([]);
  });

  it('still flags a real unknown-target edge as an error', () => {
    const specData = twoServiceSpec({
      accessControlAllowList: {
        'acl-1': {
          endpointId: 'e-missing',
          actorType: 'SERVICE',
          actorRef: 'svc-web',
          allowed: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    } as any);

    const graph = buildGraph(ctxWith(specData));

    expect(graph.findings.some((f) => f.code === 'ERR_EDGE_TARGET_UNKNOWN')).toBe(true);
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
  const at = { x: 0, y: 0 };
  const cronSpec = (events: boolean, withProcess = true): ProjectSpecification => {
    const base = twoServiceSpec();
    return {
      ...base,
      services: { ...base.services, 'svc-job': { id: 'svc-job', name: 'purger', createdAt: now, updatedAt: now } },
      processes: withProcess ? { 'p-purge': { id: 'p-purge', name: 'Purge', description: '', serviceId: 'svc-job', createdAt: now, updatedAt: now } } : {},
      cronJobs: { 'c-1': { id: 'c-1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC', createdAt: now, updatedAt: now } },
      workflows: {
        w: {
          id: 'w',
          name: 'Nightly',
          description: '',
          createdAt: now,
          updatedAt: now,
          elements: {
            cron: { type: 'cronJob', cronJobId: 'c-1', position: at },
            run: { type: 'process', processId: 'p-purge', position: at },
            ev: { type: 'event', eventId: 'e-ev', eventType: 'start', position: at },
          },
          connectors: { k1: { originId: 'cron', destinationId: 'run' }, ...(events ? { k2: { originId: 'ev', destinationId: 'run' } } : {}) },
        },
      },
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

  it('keeps a service that receives an event, has no cron process, or is called as a whole running', () => {
    expect(cronOnly(cronSpec(true))).toBe(false);
    expect(cronOnly(cronSpec(false, false))).toBe(false);
    expect(buildGraph(ctxWith(cronSpec(false))).workloads.find((w) => w.name === 'billing-api')?.cronOnly).toBe(false);
  });
});
