import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { threeServiceSpec } from '@genara/nestjs/tests/fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// MONEY field wanted by genara/extended-types is out of scope here: the apps are what counts.
const withGroups = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []) => {
  const spec = structuredClone(threeServiceSpec());
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  return {
    ...spec,
    workloads: workloadsOf(groups),
    plugins: [
      { id: 'genara/nestjs', version: '0.2.0', configuration: { options: {}, rules: {} } },
      { id: manifest.id, version: manifest.version, configuration: { options: {}, rules: {} }, ...(scope.length > 0 ? { appliesTo: scope.map((id) => ({ type: 'service', id })) } : {}) },
    ],
  } as never;
};

const render = async (specData: never) => {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      { manifest: load(nestManifestJson), module: nestModule },
      { manifest, module },
    ],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/swagger next to groups of services', () => {
  it('writes into the app of a group once and into the other apps on their own', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(store.read('services/core/src/swagger.ts')).not.toBeNull();
    expect(store.read('services/web-frontend/src/swagger.ts')).not.toBeNull();
    expect(store.read('services/billing-api/src/swagger.ts')).toBeNull();
  });

  it('names every route of a workload with the answer of its endpoint', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }]));
    const controller = store.read('services/app/src/billing-api/customers/customers.controller.ts')!;
    expect(controller).toContain('@ApiOperation({ operationId: "getCustomer" })');
    expect(controller).toContain('@ApiResponse({ status: 200, type: Customer })');
    expect(store.read('services/app/src/swagger.ts')).toContain('.addTag("billing-api")');
  });

  it('writes into services/<group> also when one group holds every service', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }]));
    expect(store.read('services/app/src/swagger.ts')).not.toBeNull();
    expect(store.read('src/swagger.ts')).toBeNull();
  });

  it('leaves the apps outside its scope alone', async () => {
    const store = await render(withGroups([], ['svc-web']));
    expect(store.read('services/web-frontend/src/swagger.ts')).not.toBeNull();
    expect(store.read('services/billing-api/src/swagger.ts')).toBeNull();
  });
});
