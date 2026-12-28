import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { threeServiceSpec } from './fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const stack = (options?: Record<string, unknown>, specData: StackInput['specData'] = MINI_SPEC): StackInput => ({
  plugins: [{ manifest, module, config: options ? { options: options as never } : undefined }],
  services: [],
  spec: stubSpec(),
  specData,
});

const MODULE = 'services/billing-api/src/app.module.ts';

describe('genara/nestjs health routes', () => {
  it('writes both routes and registers the module', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const controller = store.read('services/billing-api/src/health/health.controller.ts')!;
    expect(controller).toContain("@Get('health')");
    expect(controller).toContain("@Get('ready')");
    expect(controller).toContain('service: "billing-api"');

    const appModule = store.read(MODULE)!;
    expect(appModule).toContain("import { HealthModule } from './health/health.module';");
    expect(appModule).toContain('imports: [HealthModule]');
  });

  it('health=false writes no route and registers nothing', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack({ health: false }))).errors).toEqual([]);
    expect(store.read('services/billing-api/src/health/health.controller.ts')).toBeNull();
    expect(store.read(MODULE)).not.toContain('HealthModule');
  });

  it('readiness=false keeps only the liveness route', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ readiness: false }));
    const controller = store.read('services/billing-api/src/health/health.controller.ts')!;
    expect(controller).toContain("@Get('health')");
    expect(controller).not.toContain("@Get('ready')");
  });

  it('registers the module exactly once across re-renders', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());
    expect(store.read(MODULE)!.split('HealthModule').length - 1).toBe(2);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  // A group of services is one app: one health route pair in it, under the name of the group.
  const withGroups = (groups: { name: string; serviceIds: string[] }[]) => {
    const spec = structuredClone(threeServiceSpec());
    delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
    return {
      ...spec,
      workloads: workloadsOf(groups),
      plugins: [
        { id: 'genara/nestjs', version: '0.1.0', configuration: { options: {}, rules: {} } },
      ],
    } as never;
  };

  it('writes one pair of routes into the app of a group and one into every other app', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ groups: [{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }] } as never, withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }])));
    expect(result.errors).toEqual([]);
    expect(store.read('services/core/src/health/health.controller.ts')).toContain('service: "core"');
    expect(store.read('services/core/src/app.module.ts')).toContain('HealthModule');
    expect(store.read('services/web-frontend/src/health/health.controller.ts')).toContain('service: "web-frontend"');
    expect(store.read('services/billing-api/src/health/health.controller.ts')).toBeNull();
  });

  it('says that several services are several programs', async () => {
    const result = await runStack(new MemoryStore(), stack(undefined, withGroups([])));
    const lines = Object.values(result.reports).flatMap((report) => report.log);
    expect(lines).toContain('info: 3 service(s), each a program of its own, listening on PORT or 3020 and on HOST or every address; an invalid or unknown field answers 400');
  });

  it('writes into services/<group> also when one group holds every service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ groups: [{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }] } as never, withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }])));
    expect(result.errors).toEqual([]);
    expect(store.read('services/app/src/health/health.controller.ts')).toContain('service: "app"');
    expect(store.read('services/app/src/app.module.ts')).toContain('HealthModule');
    expect(store.read('src/app.module.ts')).toBeNull();
  });

  it('takes the readiness setting of the service for an app on its own', async () => {
    const store = new MemoryStore();
    const specData = withGroups([]) as { services: object; plugins: { id: string; appliesTo?: unknown }[] };
    specData.plugins[0]!.appliesTo = Object.keys(specData.services).map((id) => ({ type: 'service', id, ...(id === 'svc-web' ? { configuration: { options: { readiness: false } } } : {}) }));
    await runStack(store, stack(undefined, specData as never));
    expect(store.read('services/web-frontend/src/health/health.controller.ts')).not.toContain("@Get('ready')");
    expect(store.read('services/reporting/src/health/health.controller.ts')).toContain("@Get('ready')");
  });

  // The app folder is the raw service name (as every units.ts reads it); only file names inside are kebab case.
  it('writes an app on its own into services/<name> also when the name is not kebab case', async () => {
    const specData = structuredClone(MINI_SPEC) as typeof MINI_SPEC;
    specData.services['svc-api']!.name = 'Song Service';
    const store = new MemoryStore();
    const result = await runStack(store, stack(undefined, specData));
    expect(result.errors).toEqual([]);
    expect(store.read('services/Song Service/src/app.module.ts')).toContain('imports: [HealthModule]');
    expect(store.read('services/Song Service/src/invoices/invoices.controller.ts')).toContain('InvoicesController');
    expect(store.read('services/Song Service/package.json')).toContain('"name": "song-service"');
    expect(store.list().filter((path) => path.startsWith('services/song-service/'))).toEqual([]);
  });
});
