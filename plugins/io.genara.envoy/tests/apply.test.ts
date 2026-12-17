import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { EDGE_TEMPLATE, EDGE_VALUES, cookiePrefixesOf, hostsOf, prefixOf, publicPrefixesOf } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
const now = '2026-01-01T00:00:00.000Z';
// Not resolvable as a package in this workspace; the context carries the same type.
type ProjectSpecification = PluginContext['specData'];
const CHART_ROOT = 'deployment-config/app';

/** billing-api is a graph root (nothing calls it); a customer reaches two of its endpoints. */
function spec(): ProjectSpecification {
  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
  specData.workflows = {
    'wf-1': {
      createdAt: now,
      updatedAt: now,
      id: 'wf-1',
      name: 'Invoicing',
      elements: {
        customer: { type: 'actor', name: 'Customer', description: 'A paying customer.', position: { x: 0, y: 0 } },
        list: { type: 'endpoint', endpointId: 'e-1', position: { x: 1, y: 0 } },
        detail: { type: 'endpoint', endpointId: 'e-3', position: { x: 2, y: 0 } },
        create: { type: 'endpoint', endpointId: 'e-2', position: { x: 3, y: 0 } },
      },
      connectors: {
        'c-1': { createdAt: now, updatedAt: now, originId: 'customer', destinationId: 'list' },
        'c-2': { createdAt: now, updatedAt: now, originId: 'customer', destinationId: 'detail' },
        // endpoint -> endpoint inside one service: not an actor, so not public.
        'c-3': { createdAt: now, updatedAt: now, originId: 'list', destinationId: 'create' },
      },
    },
  } as unknown as ProjectSpecification['workflows'];
  return specData;
}

const stack = (options: { specData?: ProjectSpecification; maxConnections?: number; hosts?: string[] } = {}): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(helmManifestJson), module: helmModule },
    {
      manifest,
      module,
      config:
        options.maxConnections || options.hosts
          ? {
              options: {
                ...(options.maxConnections ? { maxDownstreamConnections: options.maxConnections } : {}),
                ...(options.hosts ? { hosts: options.hosts } : {}),
              },
            }
          : undefined,
    },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData: options.specData ?? spec(),
});

const helmAvailable = (): boolean =>
  Bun.spawnSync(['helm', 'version', '--short'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

/** Writes the generated chart to disk and runs the real helm binary over it, with the edge overlay. */
function helm(store: MemoryStore, args: string[]): { code: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'edge-proxy-plugin-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${CHART_ROOT}/`)) continue;
      const target = join(root, path.slice(CHART_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const result = Bun.spawnSync(['helm', ...args, '-f', join(root, 'values-edge.yaml'), root], { stderr: 'pipe', stdout: 'pipe' });
    return { code: result.exitCode, out: `${result.stdout.toString()}\n${result.stderr.toString()}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const withServiceConfig = (options: Record<string, unknown>): ProjectSpecification => {
  const specData = spec();
  specData.plugins = [
    {
      id: manifest.id,
      version: manifest.version,
      enabled: true,
      configuration: {},
      serviceIds: [],
      serviceConfiguration: { 'svc-api': { options } },
    },
  ] as unknown as ProjectSpecification['plugins'];
  return specData;
};

const AUTHZ = ['--set', 'edge.authz.host=sts.billing.svc.cluster.local', '--set', 'edge.authz.port=3000'];
const OTLP = (endpoint: string) => ['--set', `globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT=${endpoint}`];

const BASE = ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'];

describe('genara/envoy', () => {
  it('derives the public prefixes from actor arrows and writes them next to the front door', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const values = store.read(EDGE_VALUES)!;
    expect(values).toContain('frontDoor: edge-proxy');
    expect(values).toContain('maxDownstreamConnections: 1024');
    // /customers/:id is public under /customers; POST /invoices has no actor arrow, GET /invoices has.
    expect(values).toContain('    billing-api: ["/customers", "/invoices"]');
    expect(store.read(EDGE_TEMPLATE)).toContain('kind: ConfigMap');
    expect(store.read(`${CHART_ROOT}/GENESIS-CHECKLISTE.md`)).toContain('## Front door (io.genara.envoy)');
  });

  it('takes the connection cap from its option', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ maxConnections: 64 }));
    expect(store.read(EDGE_VALUES)).toContain('maxDownstreamConnections: 64');
  });

  it('lists public prefixes per service, services by name', () => {
    const arrow = (id: string, endpointId: string) => ({
      elements: { actor: { type: 'actor' }, [id]: { type: 'endpoint', endpointId } },
      connectors: { [`c-${id}`]: { originId: 'actor', destinationId: id } },
    });
    const specData = {
      services: { a: { name: 'web' }, b: { name: 'api' } },
      endpoints: { e1: { serviceId: 'a', path: '/home' }, e2: { serviceId: 'b', path: '/orders/:id' } },
      workflows: { w1: arrow('x', 'e1'), w2: arrow('y', 'e2') },
    } as unknown as ProjectSpecification;
    expect([...publicPrefixesOf({ specData }).entries()]).toEqual([['api', ['/orders']], ['web', ['/home']]]);
  });

  it('makes a whole service public under /, when an actor reaches it as a whole', () => {
    const specData = {
      services: { a: { name: 'landing' }, b: { name: 'api' } },
      endpoints: { e1: { serviceId: 'b', path: '/orders/:id' } },
      workflows: {
        w1: {
          elements: { actor: { type: 'actor' }, s: { type: 'service', serviceId: 'a' }, ghost: { type: 'service', serviceId: 'gone' }, e: { type: 'endpoint', endpointId: 'e1' } },
          connectors: {
            c1: { originId: 'actor', destinationId: 's' },
            c2: { originId: 'actor', destinationId: 'ghost' },
            c3: { originId: 'actor', destinationId: 'e' },
            c4: { originId: 's', destinationId: 'e' },
          },
        },
      },
    } as unknown as ProjectSpecification;
    expect([...publicPrefixesOf({ specData }).entries()]).toEqual([['api', ['/orders']], ['landing', ['/']]]);
  });

  it('cuts a path at its first parameter', () => {
    expect(prefixOf('/customers/:id/invoices')).toBe('/customers');
    expect(prefixOf('/invoices')).toBe('/invoices');
    expect(prefixOf('/')).toBe('/');
  });

  it('renders a front door the gateway routes to: public paths pass, the rest is 403 without an authorizer', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());

    const lint = helm(store, ['lint', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']);
    expect(lint.code).toBe(0);

    const rendered = helm(store, BASE);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('kind: Deployment\nmetadata:\n  name: edge-proxy');
    expect(rendered.out).toContain('name: billing-edge-proxy');
    // One origin: the chart's single HTTPRoute sends the project host to the front door.
    expect(rendered.out).toContain('backendRefs:\n        - name: edge-proxy\n          port: 8080');
    expect(rendered.out).toContain('- "billing.example.test"');
    expect(rendered.out).not.toContain('billing-api.example.test');
    expect(rendered.out).toContain('domains: ["billing.example.test"]');
    expect(rendered.out).toContain('prefix: "/billing-api/invoices"');
    expect(rendered.out).toContain('prefix_rewrite: "/invoices"');
    expect(rendered.out).toContain('prefix: "/billing-api/customers"');
    expect(rendered.out).toContain('prefix: "/billing-api"');
    expect(rendered.out).toContain('status: 403');
    expect(rendered.out).not.toContain('ext_authz');
    expect(rendered.out).toContain('address: billing-api.billing.svc.cluster.local');
    // Only what never reached the backend is retried; the backend hop stays plain HTTP.
    expect(rendered.out).toContain('retry_policy:\n                            retry_on: "connect-failure,reset-before-request"\n                            num_retries: 2');
    expect(rendered.out).not.toContain('UpstreamTlsContext');
  }, 30_000);

  it('wires ext_authz with mTLS to the authorizer once edge.authz is set', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    const rendered = helm(store, [
      ...BASE,
      '--set', 'edge.authz.host=sts.billing.svc.cluster.local',
      '--set', 'edge.authz.port=3000',
      '--set', 'edge.authz.spiffeId=spiffe://example.internal/ns/billing/sa/sts',
    ]);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('envoy.filters.http.ext_authz');
    expect(rendered.out).toContain('uri: sts.billing.svc.cluster.local:3000');
    expect(rendered.out).toContain('path_prefix: "/authz"');
    expect(rendered.out).toContain('failure_mode_allow: false');
    expect(rendered.out).toContain('status_on_error:\n                            code: ServiceUnavailable');
    expect(rendered.out).toContain('exact: "spiffe://example.internal/ns/billing/sa/sts"');
    expect(rendered.out).toContain('name: "spiffe://example.internal/ns/billing/sa/edge-proxy"');
    // Public routes switch the filter off per route; private ones strip the cookie and go through.
    expect(rendered.out).toContain('disabled: true');
    expect(rendered.out).toContain('request_headers_to_remove: [cookie]');
    expect(rendered.out).not.toContain('status: 403');
  }, 30_000);

  it('serves the catchAll workload at /, public, when its service config says so', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const specData = spec();
    specData.plugins = [
      {
        id: manifest.id,
        version: manifest.version,
        enabled: true,
        configuration: {},
        serviceIds: [],
        serviceConfiguration: { 'svc-api': { options: { catchAll: true } } },
      },
    ] as unknown as ProjectSpecification['plugins'];
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData }));
    expect(result.errors).toEqual([]);
    expect(store.read(EDGE_VALUES)).toContain('catchAll: "billing-api"');

    const rendered = helm(store, BASE);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('prefix: "/"\n                              route:\n                                cluster: backend_billing-api');
    expect(rendered.out).not.toContain('prefix: "/billing-api"');
    expect(rendered.out).not.toContain('status: 403');
  }, 30_000);

  it('keeps the cookie on the paths a service names, longest first, and only behind ext_authz', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData: withServiceConfig({ cookiePrefixes: ['logout', 'sessions/active/', 'logout'] }) }));
    expect(result.errors).toEqual([]);
    expect(store.read(EDGE_VALUES)).toContain('  cookiePrefixes:\n    billing-api: ["sessions/active", "logout"]');

    const rendered = helm(store, [...BASE, ...AUTHZ]);
    expect(rendered.code).toBe(0);
    const keep = rendered.out.indexOf('prefix: "/billing-api/sessions/active"');
    const logout = rendered.out.indexOf('prefix: "/billing-api/logout"');
    const strip = rendered.out.indexOf('prefix: "/billing-api"\n');
    expect(keep).toBeGreaterThan(0);
    expect(logout).toBeGreaterThan(keep);
    expect(strip).toBeGreaterThan(logout);
    expect(rendered.out).toContain('prefix_rewrite: "/logout"');

    // Without an authorizer the prefix answers 403 anyway; no route may bypass that.
    expect(helm(store, BASE).out).not.toContain('/billing-api/logout');
  }, 30_000);

  it('answers to additional hosts at the Envoy and lists them on the HTTPRoute', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ hosts: ['www.example.test', 'app.example.test'] }));
    expect(result.errors).toEqual([]);
    expect(store.read(EDGE_VALUES)).toContain('  hosts: ["www.example.test", "app.example.test"]');

    const rendered = helm(store, BASE);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('domains: ["billing.example.test", "www.example.test", "app.example.test"]');
    expect(rendered.out).toContain('hostnames:\n    - "billing.example.test"\n    - "www.example.test"\n    - "app.example.test"');
  }, 30_000);

  it('writes an empty hosts list by default and keeps the single host', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read(EDGE_VALUES)).toContain('  hosts: []');
    const rendered = helm(store, BASE);
    expect(rendered.out).toContain('domains: ["billing.example.test"]');
    expect(rendered.out).toContain('hostnames:\n    - "billing.example.test"\n  rules:');
  }, 30_000);

  it('drops a repeated host and refuses names that are not lowercase DNS names', () => {
    expect(hostsOf([' www.example.test ', 'www.example.test'])).toEqual(['www.example.test']);
    expect(hostsOf(undefined)).toEqual([]);
    expect(() => hostsOf(['WWW.example.test'])).toThrow('lowercase DNS names');
    expect(() => hostsOf(['no-dot'])).toThrow('lowercase DNS names');
    expect(() => hostsOf([`${'a'.repeat(201)}.example.test`])).toThrow('lowercase DNS names');
  });

  it('writes an empty cookie map when no service names a path', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read(EDGE_VALUES)).toContain('  cookiePrefixes:\n    {}');
  });

  it('refuses a cookie path that is not plain path segments, and ignores one on the catchAll workload', () => {
    const root = { name: 'billing-api', serviceId: 'svc-api' } as Parameters<typeof cookiePrefixesOf>[0][number];
    const config = (cookiePrefixes: unknown) =>
      ({ 'svc-api': { options: { cookiePrefixes }, rules: {} } }) as unknown as Parameters<typeof cookiePrefixesOf>[1];
    const logs: string[] = [];
    const log = (_level: 'info' | 'warn', message: string) => void logs.push(message);

    expect(() => cookiePrefixesOf([root], config(['ok', 'a b', 'x"y']), undefined, log)).toThrow('"a b", "x\\"y"');
    expect(cookiePrefixesOf([root], config(['sessions']), 'billing-api', log).size).toBe(0);
    expect(logs[0]).toContain('cookiePrefixes ignored');
    expect(cookiePrefixesOf([root], config('sessions'), undefined, log).size).toBe(0);
    expect(cookiePrefixesOf([root], {}, undefined, log).size).toBe(0);
  });

  it('sends spans to the collector globalEnv names, with the egress to its namespace', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());

    const rendered = helm(store, [...BASE, ...OTLP('http://otel-collector.observability.svc.cluster.local:4318/')]);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('name: envoy.tracers.opentelemetry');
    expect(rendered.out).toContain('uri: "http://otel-collector.observability.svc.cluster.local:4318/v1/traces"');
    expect(rendered.out).toContain('address: otel-collector.observability.svc.cluster.local\n                          port_value: 4318');
    expect(rendered.out).toContain('name: edge-proxy-otlp');
    expect(rendered.out).toContain('k8s:io.kubernetes.pod.namespace: observability\n      toPorts:');
    expect(rendered.out).toContain('trace_id: "%TRACE_ID%"');

    // No port in the URL: OTLP/HTTP's default.
    expect(helm(store, [...BASE, ...OTLP('http://collector.obs.svc')]).out).toContain('port: "4318"');
  }, 30_000);

  it('renders no tracing without a real endpoint, and refuses one it cannot reach', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());

    expect(helm(store, BASE).out).not.toContain('tracing:');
    const placeholder = helm(store, [...BASE, ...OTLP('REPLACE_ME_OTLP_ENDPOINT')]);
    expect(placeholder.code).toBe(0);
    expect(placeholder.out).not.toContain('otel_collector');

    const tls = helm(store, [...BASE, ...OTLP('https://collector.obs.svc:4318')]);
    expect(tls.code).not.toBe(0);
    expect(tls.out).toContain('plain OTLP/HTTP');
    // No namespace to open the egress to: an outside host, or a Service name without .svc.
    for (const endpoint of ['http://collector.example.com:4318', 'http://collector:4318']) {
      const outside = helm(store, [...BASE, ...OTLP(endpoint)]);
      expect(outside.code).not.toBe(0);
      expect(outside.out).toContain('needs an in-cluster host <service>.<namespace>.svc');
    }
  }, 30_000);

  it('refuses a service that carries the front door name', async () => {
    const specData = spec();
    specData.services['svc-api']!.name = 'edge-proxy';
    const result = await runStack(new MemoryStore(), stack({ specData }));
    expect(JSON.stringify(result.errors)).toContain('a service is named edge-proxy');
  });

  it('refuses catchAll on two workloads', async () => {
    const specData = withServiceConfig({ catchAll: true });
    specData.services = { ...specData.services, 'svc-web': { ...specData.services['svc-api']!, id: 'svc-web', name: 'billing-web' } };
    specData.endpoints = { ...specData.endpoints, 'e-web': { ...specData.endpoints['e-1']!, id: 'e-web', serviceId: 'svc-web' } };
    (specData.plugins![0] as { serviceConfiguration: Record<string, unknown> }).serviceConfiguration['svc-web'] = { options: { catchAll: true } };
    const result = await runStack(new MemoryStore(), { ...stack({ specData }), services: [{ id: 'svc-api' }, { id: 'svc-web' }] });
    expect(JSON.stringify(result.errors)).toContain('only one workload can be served at /');
  });

  it('writes nothing when no service is exposed', async () => {
    const store = new MemoryStore();
    const specData = { ...spec(), services: {}, endpoints: {}, workflows: {} } as ProjectSpecification;
    const result = await runStack(store, { ...stack({ specData }), services: [] });
    expect(result.errors).toEqual([]);
    expect(store.read(EDGE_VALUES)).toBeNull();
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
