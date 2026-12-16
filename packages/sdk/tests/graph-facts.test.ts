import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';

import type { PluginContext } from '../src/context.js';
import { buildGraph, callersOf, portOf, targetsOf } from '../src/graph.js';

// The graph is what every deployment plugin renders from: ports, databases, secrets, and who
// may call whom. A wrong fact here becomes a manifest that deploys, runs, and cannot talk.
const now = new Date('2026-01-01T00:00:00.000Z');

type Ctx = {
  specData: Partial<ProjectSpecification>;
  options?: Record<string, unknown>;
  prismaWrote?: string[];
};

function ctxWith({ specData, options = {}, prismaWrote }: Ctx): PluginContext {
  const report = prismaWrote
    ? { created: prismaWrote, modified: [] as string[], deleted: [] as string[] }
    : undefined;

  return {
    specData: { name: 'p', slug: 'p', ...specData } as ProjectSpecification,
    config: { options, rules: {} },
    serviceConfig: {},
    plugins: {
      has: (id: string) => id === 'genara/prisma' && report !== undefined,
      get: (id: string) =>
        id === 'genara/prisma' && report ? ({ report } as never) : undefined,
      all: () => [],
    },
    workspace: {} as PluginContext['workspace'],
    spec: {} as PluginContext['spec'],
    log: () => {},
  } as PluginContext;
}

const service = (id: string, name: string) => ({ id, name, createdAt: now, updatedAt: now });
const endpoint = (id: string, serviceId: string) => ({
  id,
  name: id,
  method: 'GET',
  path: '/',
  serviceId,
  createdAt: now,
  updatedAt: now,
});

const twoServices = {
  services: {
    'svc-api': service('svc-api', 'billing-api'),
    'svc-web': service('svc-web', 'web-frontend'),
  },
  endpoints: { 'e-api': endpoint('e-api', 'svc-api'), 'e-web': endpoint('e-web', 'svc-web') },
  accessControlAllowList: {},
  variables: {},
  variableServiceAssociations: {},
} as unknown as Partial<ProjectSpecification>;

describe('ports', () => {
  // From the base plus the position in the NAME-sorted list, so the same spec always yields the
  // same numbers. A port addresses no state, so a shift on rename is harmless -- the names that
  // DO address state come from the slug.
  it('counts up from the base in name order', () => {
    const graph = buildGraph(ctxWith({ specData: twoServices }));

    expect(graph.workloads.map((workload) => [workload.name, workload.port])).toEqual([
      ['billing-api', 3000],
      ['web-frontend', 3001],
    ]);
  });

  it('takes the base and the replica count from the options', () => {
    const graph = buildGraph(
      ctxWith({ specData: twoServices, options: { basePort: 8080, replicas: 3 } }),
    );

    expect(portOf(graph, 'billing-api')).toBe(8080);
    expect(graph.workloads.every((workload) => workload.replicas === 3)).toBe(true);
  });

  // A non-numeric option is a misconfiguration, and falling back beats generating a manifest
  // with `port: "many"` in it.
  it('ignores an option that is not a number', () => {
    const graph = buildGraph(
      ctxWith({ specData: twoServices, options: { basePort: 'many', replicas: null } }),
    );

    expect(portOf(graph, 'billing-api')).toBe(3000);
    expect(graph.workloads[0]!.replicas).toBe(1);
  });

  it('answers 0 for a workload the graph does not have', () => {
    expect(portOf(buildGraph(ctxWith({ specData: twoServices })), 'nope')).toBe(0);
  });
});

describe('databases', () => {
  // Not "was prisma enabled" but "did prisma write a schema for THIS service" -- a plugin that
  // ran without producing one must not get a database provisioned.
  it('marks only the services prisma actually wrote a schema for', () => {
    const graph = buildGraph(
      ctxWith({
        specData: twoServices,
        prismaWrote: ['services/billing-api/prisma/schema.prisma', 'services/billing-api/README.md'],
      }),
    );

    expect(graph.workloads.find((w) => w.name === 'billing-api')?.database).toBe(true);
    expect(graph.workloads.find((w) => w.name === 'web-frontend')?.database).toBe(false);
  });

  it('marks none at all when prisma did not run', () => {
    const graph = buildGraph(ctxWith({ specData: twoServices }));

    expect(graph.workloads.every((workload) => workload.database === false)).toBe(true);
  });
});

describe('secrets and env', () => {
  const withVariables = {
    ...twoServices,
    variables: {
      'v-1': { id: 'v-1', name: 'API Key', kind: 'secret', value: '', createdAt: now, updatedAt: now },
      'v-2': { id: 'v-2', name: 'db url', kind: 'secret', value: '', createdAt: now, updatedAt: now },
      'v-3': { id: 'v-3', name: 'log level', kind: 'plaintext', value: 'info', createdAt: now, updatedAt: now },
      'v-4': { id: 'v-4', name: 'region', kind: 'plaintext', value: 'eu', createdAt: now, updatedAt: now },
    },
    variableServiceAssociations: {
      'a-1': { id: 'a-1', variableId: 'v-1', serviceId: 'svc-api' },
      'a-2': { id: 'a-2', variableId: 'v-2', serviceId: 'svc-api' },
      // The same variable twice: the assignment table allows it, the manifest must not repeat it.
      'a-3': { id: 'a-3', variableId: 'v-1', serviceId: 'svc-api' },
      // An association pointing at a variable that no longer exists.
      'a-4': { id: 'a-4', variableId: 'gone', serviceId: 'svc-api' },
      'a-5': { id: 'a-5', variableId: 'v-3', serviceId: 'svc-api', overrideValue: 'debug' },
      'a-6': { id: 'a-6', variableId: 'v-4', serviceId: 'svc-api' },
    },
  };
  const workload = (name: string) =>
    buildGraph(ctxWith({ specData: withVariables as never })).workloads.find((w) => w.name === name);

  it('collects only the secret keys per service, deduplicated and sorted', () => {
    expect(workload('billing-api')?.secrets).toEqual(['API_KEY', 'DB_URL']);
  });

  it('gives a plaintext variable its own value, else the project default, sorted by key', () => {
    expect(workload('billing-api')?.env).toEqual({ LOG_LEVEL: 'debug', REGION: 'eu' });
    expect(Object.keys(workload('billing-api')?.env ?? {})).toEqual(['LOG_LEVEL', 'REGION']);
  });

  it('never lists a plaintext variable as a secret nor a secret as env', () => {
    expect(workload('billing-api')?.secrets).not.toContain('LOG_LEVEL');
    expect(workload('billing-api')?.env).not.toHaveProperty('API_KEY');
  });

  it('leaves a service without variables with empty lists', () => {
    expect(workload('web-frontend')?.secrets).toEqual([]);
    expect(workload('web-frontend')?.env).toEqual({});
  });
});

describe('callersOf and targetsOf', () => {
  // Both read the same edge list from opposite ends; a network policy is generated from each.
  const graph = () =>
    buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          accessControlAllowList: {
            'acl-1': {
              endpointId: 'e-api',
              actorType: 'SERVICE',
              actorRef: 'svc-web',
              allowed: true,
              createdAt: now,
              updatedAt: now,
            },
          },
        } as never,
      }),
    );

  it('names who may call a workload', () => {
    expect(callersOf(graph(), 'billing-api')).toEqual(['web-frontend']);
    expect(callersOf(graph(), 'web-frontend')).toEqual([]);
  });

  it('names where a workload may go', () => {
    expect(targetsOf(graph(), 'web-frontend')).toEqual(['billing-api']);
    expect(targetsOf(graph(), 'billing-api')).toEqual([]);
  });
});

describe('findings', () => {
  // A service nothing can reach is a dead rule, not a failure -- so a warning, and the message
  // says what to look at.
  it('warns about a workload with no path from an exposed one', () => {
    const graph = buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          services: {
            ...twoServices.services,
            'svc-orphan': service('svc-orphan', 'orphan-worker'),
          },
        } as never,
      }),
    );

    expect(graph.findings).toContainEqual({
      severity: 'warning',
      code: 'WARN_SERVICE_UNREACHABLE',
      message: 'orphan-worker: no path from an exposed service — dead rule?',
    });
  });

  // plugin-runner is only reached over NATS: an event from an exposed service counts as a way,
  // and it still does not become a token edge.
  it('counts an event between two services as a way, and keeps it out of the edges', () => {
    const specData = {
      ...twoServices,
      services: {
        ...twoServices.services,
        'svc-runner': service('svc-runner', 'plugin-runner'),
        'svc-lonely': service('svc-lonely', 'model-gateway'),
      },
      events: { 'ev-1': { id: 'ev-1', name: 'plugin.job.export' } },
      processes: {
        'p-send': { id: 'p-send', serviceId: 'svc-api' },
        'p-run': { id: 'p-run', serviceId: 'svc-runner' },
      },
      workflows: {
        'wf-1': {
          elements: {
            'el-send': { type: 'process', processId: 'p-send' },
            'el-event': { type: 'event', eventId: 'ev-1' },
            'el-run': { type: 'process', processId: 'p-run' },
          },
          connectors: {
            'c-1': { originId: 'el-send', destinationId: 'el-event' },
            'c-2': { originId: 'el-event', destinationId: 'el-run' },
          },
        },
      },
    } as never;

    const graph = buildGraph(ctxWith({ specData }));

    expect(graph.unreachable).toEqual(['model-gateway']);
    expect(graph.edges).toEqual([]);
    expect(graph.findings.map((finding) => finding.message)).toEqual([
      'model-gateway: no path from an exposed service — dead rule?',
    ]);
  });

  it('ignores an event nobody consumes and an event nobody sends', () => {
    const specData = {
      ...twoServices,
      services: { ...twoServices.services, 'svc-runner': service('svc-runner', 'plugin-runner') },
      events: { 'ev-1': { id: 'ev-1', name: 'a' }, 'ev-2': { id: 'ev-2', name: 'b' } },
      processes: {
        'p-send': { id: 'p-send', serviceId: 'svc-api' },
        'p-run': { id: 'p-run', serviceId: 'svc-runner' },
      },
      workflows: {
        'wf-1': {
          elements: {
            'el-send': { type: 'process', processId: 'p-send' },
            'el-out': { type: 'event', eventId: 'ev-1' },
            'el-in': { type: 'event', eventId: 'ev-2' },
            'el-run': { type: 'process', processId: 'p-run' },
            'el-end': { type: 'endpoint', endpointId: 'e-web' },
            'el-actor': { type: 'actor', name: 'World' },
          },
          connectors: {
            'c-1': { originId: 'el-send', destinationId: 'el-out' },
            'c-2': { originId: 'el-in', destinationId: 'el-run' },
            'c-3': { originId: 'el-in', destinationId: 'el-end' },
            'c-4': { originId: 'el-actor', destinationId: 'el-out' },
          },
        },
      },
    } as never;

    expect(buildGraph(ctxWith({ specData })).unreachable).toEqual(['plugin-runner']);
  });

  // web-frontend has no endpoint: an actor's arrow into the whole service is what makes it public.
  it('treats a service an actor reaches as a whole as an entry point, and a service it calls as reachable', () => {
    const specData = {
      services: {
        'svc-web': service('svc-web', 'helix-docs-web'),
        'svc-api': service('svc-api', 'helix-docs-api'),
        'svc-lonely': service('svc-lonely', 'model-gateway'),
      },
      endpoints: {},
      accessControlAllowList: {},
      variables: {},
      variableServiceAssociations: {},
      processes: { 'p-web': { id: 'p-web', serviceId: 'svc-web' } },
      workflows: {
        'wf-1': {
          name: 'Docs',
          elements: {
            'el-world': { type: 'actor', name: 'World' },
            'el-web': { type: 'service', serviceId: 'svc-web' },
            'el-proc': { type: 'process', processId: 'p-web' },
            'el-api': { type: 'service', serviceId: 'svc-api' },
            'el-ghost': { type: 'service', serviceId: 'svc-deleted' },
          },
          connectors: {
            'c-1': { originId: 'el-world', destinationId: 'el-web' },
            'c-2': { originId: 'el-proc', destinationId: 'el-api' },
            'c-3': { originId: 'el-world', destinationId: 'el-ghost' },
          },
        },
      },
    } as never;

    const graph = buildGraph(ctxWith({ specData }));

    expect(graph.workloads.map((w) => [w.name, w.exposed])).toEqual([
      ['helix-docs-api', false],
      ['helix-docs-web', true],
      ['model-gateway', false],
    ]);
    expect(graph.edges).toEqual([
      { from: 'helix-docs-web', to: 'helix-docs-api', path: '*', kind: 'token' },
      { from: 'World', to: 'helix-docs-web', path: '*', kind: 'token', external: true },
    ]);
    expect(graph.unreachable).toEqual(['model-gateway']);
  });

  // A tool is no workload of ours and no edge of the graph; what an actor and a service may reach on it is kept apart.
  it('lists external tools with the plugins installed on them and keeps their arrows out of the edges', () => {
    const specData = {
      services: { 'svc-api': service('svc-api', 'api'), 'svc-hook': service('svc-hook', 'hook-receiver'), 'svc-lonely': service('svc-lonely', 'model-gateway') },
      endpoints: { 'e-hook': { ...endpoint('e-hook', 'svc-hook'), path: '/hooks' } },
      externalTools: { 't-git': { id: 't-git', name: 'gitlab', description: 'Code host' }, 't-run': { id: 't-run', name: 'runner' } },
      plugins: [
        { id: 'io.ex.git', enabled: true, toolIds: ['t-git'] },
        { id: 'io.ex.off', enabled: false, toolIds: ['t-git'] },
      ],
      accessControlAllowList: {},
      variables: {},
      variableServiceAssociations: {},
      processes: { 'p-api': { id: 'p-api', serviceId: 'svc-api' } },
      workflows: {
        'wf-1': {
          name: 'Git',
          elements: {
            'el-world': { type: 'actor', name: 'World' },
            'el-git-api': { type: 'externalTool', toolId: 't-git', endpointKey: 'api' },
            'el-git': { type: 'externalTool', toolId: 't-git' },
            'el-hook': { type: 'endpoint', endpointId: 'e-hook' },
            'el-proc': { type: 'process', processId: 'p-api' },
            'el-run': { type: 'externalTool', toolId: 't-run' },
            'el-svc': { type: 'service', serviceId: 'svc-hook' },
          },
          connectors: {
            'c-1': { originId: 'el-world', destinationId: 'el-git-api' },
            'c-2': { originId: 'el-git', destinationId: 'el-hook' },
            'c-3': { originId: 'el-proc', destinationId: 'el-git' },
            'c-4': { originId: 'el-git', destinationId: 'el-run' },
            'c-5': { originId: 'el-run', destinationId: 'el-svc' },
          },
        },
      },
    } as never;

    const graph = buildGraph(ctxWith({ specData }));

    expect(graph.tools).toEqual([
      { id: 't-git', name: 'gitlab', description: 'Code host', installedBy: ['io.ex.git'] },
      { id: 't-run', name: 'runner', installedBy: [] },
    ]);
    expect(graph.toolEdges).toEqual([
      { from: 'api', fromKind: 'service', to: 'gitlab', toKind: 'tool', path: '*' },
      { from: 'gitlab', fromKind: 'tool', to: 'hook-receiver', toKind: 'service', path: '/hooks' },
      { from: 'gitlab', fromKind: 'tool', to: 'runner', toKind: 'tool', path: '*' },
      { from: 'runner', fromKind: 'tool', to: 'hook-receiver', toKind: 'service', path: '*' },
      { from: 'World', fromKind: 'actor', to: 'gitlab', toKind: 'tool', endpointKey: 'api', path: '*' },
    ]);
    expect(graph.edges).toEqual([]);
    expect(graph.workloads.map((workload) => workload.name)).toEqual(['api', 'hook-receiver', 'model-gateway']);
    // The tool an actor reaches is a way in: hook-receiver is reached through it, api only calls it, model-gateway stays dead.
    expect(graph.unreachable).toEqual(['api', 'model-gateway']);
  });

  it('has no tools and no tool edges for a spec without them', () => {
    const graph = buildGraph(ctxWith({ specData: twoServices }));

    expect(graph.tools).toEqual([]);
    expect(graph.toolEdges).toEqual([]);
  });

  // A SERVICE entry whose actorRef names no service: the rule looks like a grant and grants
  // nothing, because no workload will ever carry that identity. An error, not a warning.
  it('errors on a service caller that is not a service', () => {
    const graph = buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          accessControlAllowList: {
            'acl-1': {
              endpointId: 'e-api',
              actorType: 'SERVICE',
              actorRef: 'svc-deleted',
              allowed: true,
              createdAt: now,
              updatedAt: now,
            },
          },
        } as never,
      }),
    );

    expect(graph.findings).toContainEqual({
      severity: 'error',
      code: 'ERR_EDGE_ACTOR_UNKNOWN',
      message: 'svc-deleted -> billing-api: caller is not a service',
    });
  });

  // A NAMED_ACTOR is external by definition -- "World" is not a workload, and demanding that it
  // be one would flag every public entry point.
  it('does not demand that a named actor be a service', () => {
    const graph = buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          accessControlAllowList: {
            'acl-1': {
              endpointId: 'e-api',
              actorType: 'NAMED_ACTOR',
              actorRef: 'World',
              allowed: true,
              createdAt: now,
              updatedAt: now,
            },
          },
        } as never,
      }),
    );

    expect(graph.findings.map((finding) => finding.code)).not.toContain('ERR_EDGE_ACTOR_UNKNOWN');
  });

  // Sorted by message, so two runs over the same spec produce the same list and a diff of the
  // generated manifest stays readable.
  it('returns the findings in a stable order', () => {
    const graph = buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          services: {
            ...twoServices.services,
            'svc-b': service('svc-b', 'b-worker'),
            'svc-a': service('svc-a', 'a-worker'),
          },
        } as never,
      }),
    );

    const messages = graph.findings.map((finding) => finding.message);
    expect([...messages].sort()).toEqual(messages);
  });
});

describe('the graph header', () => {
  it('carries the project name and the slug that addresses state', () => {
    const graph = buildGraph(
      ctxWith({ specData: { ...twoServices, name: 'Billing', slug: 'billing' } as never }),
    );

    expect(graph.project).toBe('Billing');
    expect(graph.namespace).toBe('billing');
  });

  // A service without an id cannot be addressed by an endpoint or an ACL entry, so it is left
  // out rather than emitted as a workload nothing can reference.
  it('skips a service that has no id', () => {
    const graph = buildGraph(
      ctxWith({
        specData: {
          ...twoServices,
          services: { ...twoServices.services, broken: { name: 'no-id', createdAt: now, updatedAt: now } },
        } as never,
      }),
    );

    expect(graph.workloads.map((workload) => workload.name)).not.toContain('no-id');
  });

  it('produces an empty graph for a spec with no services at all', () => {
    const graph = buildGraph(ctxWith({ specData: { name: 'p', slug: 'p' } }));

    expect(graph.workloads).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.findings).toEqual([]);
  });
});
