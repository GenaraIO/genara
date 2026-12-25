import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { threeServiceSpec } from './fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const withGroups = (groups: { name: string; serviceIds: string[] }[], overrides: Record<string, string> = {}) => {
  const spec = structuredClone(threeServiceSpec());
  const stamp = { createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-01T00:00:00.000Z') };
  const target = spec as unknown as { variables: Record<string, unknown>; variableServiceAssociations: Record<string, unknown> };
  target.variables = { 'v-1': { ...stamp, id: 'v-1', name: 'PAGE_SIZE', description: 'Rows.', kind: 'plaintext', value: '20' } };
  target.variableServiceAssociations = Object.fromEntries(['svc-api', 'svc-report'].map((serviceId, index) => [`a-${index}`, { ...stamp, id: `a-${index}`, serviceId, variableId: 'v-1', ...(overrides[serviceId] ? { overrideValue: overrides[serviceId] } : {}) }]));
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  return {
    ...spec,
    workloads: workloadsOf(groups),
    plugins: [
      { id: 'genara/nestjs', version: '0.2.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
    ],
  } as never;
};

const render = async (specData: never) => {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      { manifest, module },
    ],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/nestjs validated environment next to groups of services', () => {
  it('writes the schema of every app on its own', async () => {
    const store = await render(withGroups([]));
    expect(store.read('services/billing-api/src/config/env.ts')).toContain('PAGE_SIZE');
    expect(store.read('services/reporting/src/config/env.ts')).toContain('PAGE_SIZE');
    expect(store.read('services/web-frontend/src/config/env.ts')).toBeNull();
  });

  it('writes one schema for a group, with the variables of its services', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(store.read('services/core/src/config/env.ts')).toContain('PAGE_SIZE');
    expect(store.read('services/billing-api/src/config/env.ts')).toBeNull();
  });

  it('refuses a group whose services give one variable two values: an app has one environment', async () => {
    const group = [{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }];
    const result = await runStack(new MemoryStore(), {
      plugins: [
        { manifest, module },
      ],
      services: [],
      spec: stubSpec(),
      specData: withGroups(group, { 'svc-api': '50' }),
    });
    expect(result.errors.join()).toContain('an app has one environment');
  });
});
