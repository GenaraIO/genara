import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connect, ep, fn, runStack, type StackInput, stubSpec, tool, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { closesCycle } from '../src/call-plan';
import { readCalls } from '../src/group/calls';
import { threeServiceSpec } from './fixture';

type Spec = StackInput['specData'];

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const ALL = ['svc-api', 'svc-report', 'svc-web'];

const buildSpec = (groups: { name: string; serviceIds: string[] }[], scope: string[] = [], change: (spec: ReturnType<typeof threeServiceSpec>) => unknown = () => undefined): Spec => {
  const base = threeServiceSpec();
  delete (base.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  const spec = (change(base) ?? base) as ReturnType<typeof threeServiceSpec>;
  return { ...spec, workloads: workloadsOf(groups), plugins: [{ id: 'genara/nestjs', version: '0.16.0', configuration: { options: {}, rules: {} }, ...(scope.length > 0 ? { appliesTo: scope.map((id) => ({ type: 'service', id })) } : {}) }] } as never;
};

const stack = (specData: Spec): StackInput => ({ plugins: [{ manifest: load(manifestJson), module }], services: [], spec: stubSpec(), specData });

const render = async (specData: Spec) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const app = buildSpec([{ name: 'app', serviceIds: ALL }]);

describe('genara/nestjs with the services of a workload in one app', () => {
  it('gives every service a folder with a folder per resource, laid out as in an app of its own', async () => {
    const { store } = await render(app);
    expect(store.list().filter((path) => path.startsWith('services/') && !path.startsWith('services/app/'))).toEqual([]);
    const classes = store.list().filter((path) => /\.(controller|service|module)\.ts$/.test(path) && !path.includes('/health/'));
    expect(classes).toEqual([
      'services/app/src/access-control/access-control.module.ts',
      'services/app/src/app.module.ts',
      'services/app/src/billing-api/customers/customers.controller.ts',
      'services/app/src/billing-api/customers/customers.service.ts',
      'services/app/src/billing-api/invoices/invoices.service.ts',
      'services/app/src/reporting/refresh/refresh.service.ts',
      'services/app/src/reporting/reporting/reporting.service.ts',
      'services/app/src/web-frontend/web-frontend/web-frontend.controller.ts',
      'services/app/src/web-frontend/web-frontend/web-frontend.service.ts',
    ]);
    expect(store.list().some((path) => path.endsWith('.spec.ts'))).toBe(false);
    for (const path of ['.gitignore', '.env-example', 'README.md', 'package.json', 'tsconfig.json']) expect(store.read(`services/app/${path}`)).not.toBeNull();
    await assertDeterministic(stack(app));
  });

  it('puts the name of the service in front of its routes and leaves an endpoint out that only a service inside calls', async () => {
    const { store, log } = await render(app);
    const controller = store.read('services/app/src/billing-api/customers/customers.controller.ts')!;
    expect(controller).toContain("@Controller('billing-api')");
    expect(controller).toContain("from '../../dto/customer.dto'");
    expect(store.read('services/app/README.md')).toContain('\n- billing-api');
    expect(log.join('\n')).toContain('app: 3 service(s) in one program');
  });

  it('writes empty methods with their types, and nothing that has to go first', async () => {
    const { store } = await render(app);
    const service = store.read('services/app/src/billing-api/customers/customers.service.ts')!;
    expect(service).toMatch(/async getCustomer\([^)]*\): Promise<Customer> \{\}/);
    expect(store.list().map((path) => store.read(path)!).join('\n')).not.toMatch(/not implemented|NotImplemented|your code/i);
  });

  it('hands a service the ones its endpoints call, with forwardRef only where they call back', async () => {
    const { store } = await render(app);
    const web = store.read('services/app/src/web-frontend/web-frontend/web-frontend.service.ts')!;
    expect(web).toContain('  constructor(\n    private readonly customers: CustomersService,\n    private readonly invoices: InvoicesService,\n  ) {}\n\n  async index()');
    expect(web).toContain("import { InvoicesService } from '../../billing-api/invoices/invoices.service';");
    expect(web).not.toContain('forwardRef');
    const back = await render(buildSpec([{ name: 'app', serviceIds: ALL }], [], (spec) => connect(spec, [ep('e-refresh'), ep('e-1')])));
    const refresh = back.store.read('services/app/src/reporting/refresh/refresh.service.ts')!;
    expect(refresh).toContain('type Relation<T> = T;');
    expect(refresh).toContain('@Inject(forwardRef(() => InvoicesService)) private readonly invoices: Relation<InvoicesService>');
  });

  it('imports two classes of one name under two names', async () => {
    const same = buildSpec([{ name: 'app', serviceIds: ALL }], [], (spec) => void Object.assign(spec.endpoints['e-refresh']!, { path: '/invoices/refresh' }));
    const appModule = (await render(same)).store.read('services/app/src/app.module.ts')!;
    expect(appModule).toContain("import { InvoicesService } from './billing-api/invoices/invoices.service';");
    expect(appModule).toContain("import { InvoicesService as InvoicesService2 } from './reporting/invoices/invoices.service';");
    expect(appModule).toContain('InvoicesService2, ReportingService, WebFrontendService]');
  });

  it('makes a route of an endpoint a service outside calls, which gets a class for the call', async () => {
    const { store, log } = await render(buildSpec([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(store.read('services/core/src/billing-api/invoices/invoices.controller.ts')).toContain('InvoicesController');
    const client = store.read('services/web-frontend/src/service-clients/billing-api.client.ts');
    expect(client).toContain("urlKey: 'CORE_URL'");
    expect(client).toContain('path: path`/billing-api/invoices`');
    expect(log.join('\n')).not.toContain('HTTP client');
  });

  it('names the calls of a service it does not write', async () => {
    const { log } = await render(buildSpec([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }], ['svc-api', 'svc-report']));
    expect(log.join('\n')).toMatch(/warn: core: these calls come from services this plugin does not write.*web-frontend -> \w+ \/\S* of billing-api/);
  });

  it('writes nothing for a service outside its scope, also none of the files every app gets', async () => {
    const { store } = await render(buildSpec([], ['svc-api']));
    expect(store.list().filter((path) => path.startsWith('services/') && !path.startsWith('services/billing-api/'))).toEqual([]);
  });

  it('keeps the folder of a service apart from those of the plugins', async () => {
    const { store } = await render(buildSpec([{ name: 'app', serviceIds: ALL }], [], (spec) => void Object.assign(spec.services['svc-report']!, { name: 'health' })));
    expect(store.read('services/app/src/health-service/refresh/refresh.service.ts')).not.toBeNull();
    expect(store.read('services/app/src/health/health.controller.ts')).toContain('HealthController');
  });

  it('skips the types of a service with a dangling one and says so', async () => {
    const dangling = buildSpec([{ name: 'app', serviceIds: ALL }], [], (spec) => {
      spec.endpointResponseDataTypeAssociations = { ...spec.endpointResponseDataTypeAssociations, gone: { id: 'gone', endpointId: 'e-web', httpStatusCode: 200, dataTypeId: 'dt-unknown' } } as never;
    });
    const { store, log } = await render(dangling);
    expect(log.join('\n')).toContain('warn: data types of web-frontend skipped');
    expect(store.read('services/app/src/dto/customer.dto.ts')).not.toBeNull();
  });
});

describe('the calls of a workload', () => {
  it('routes what an actor or a tool calls and keeps a call inside one service out', () => {
    const spec = connect({ ...threeServiceSpec(), externalTools: { 't-hook': { name: 'hook' } } as never, connections: {} }, [tool('t-hook'), ep('e-1')], [ep('e-web'), ep('e-refresh')], [ep('e-refresh'), ep('e-refresh')], [fn('p-1'), ep('e-refresh')]);
    const { routed, leaving } = readCalls(spec, new Set(ALL));
    expect([routed.has('e-1'), routed.has('e-refresh'), leaving]).toEqual([true, false, []]);
  });

  it('keeps the route of an endpoint nobody calls yet', () => {
    const spec = { ...threeServiceSpec(), connections: {} };
    const own = Object.keys(spec.endpoints).filter((id) => spec.endpoints[id]!.serviceId === 'svc-api');
    expect(own.length).toBeGreaterThan(0);
    expect(readCalls(spec, new Set(['svc-api']))).toEqual({ routed: new Set(own), leaving: [] });
  });

  it('survives a spec without connections, endpoints or functions', () => {
    expect(readCalls({} as never, new Set())).toEqual({ routed: new Set(), leaving: [] });
  });

  it('finds a way back, also over one it has seen before', () => {
    const calls = new Map([['a', new Set(['b'])], ['b', new Set(['c', 'd'])], ['c', new Set(['d'])], ['d', new Set(['b', 'a'])]]);
    expect(closesCycle(calls, 'a', 'b')).toBe(true);
    expect(closesCycle(new Map([['web', new Set(['api'])]]), 'web', 'api')).toBe(false);
  });
});
