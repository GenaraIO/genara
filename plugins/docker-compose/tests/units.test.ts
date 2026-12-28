import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { connectionsOf, ep, runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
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
  // web-frontend may call billing-api's createInvoice (e-1); nothing else calls between services.
  spec.connections = connectionsOf([ep('e-web'), ep('e-1')]);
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
      { manifest, module, config: { options: { acknowledgeDowngrade: true } } },
    ],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

const COMPOSE = 'deployment-config/compose/docker-compose.yaml';

describe('genara/docker-compose next to groups of services', () => {
  it('builds a service on its own from its folder', async () => {
    const compose = (await render(withGroups([]))).read(COMPOSE)!;
    expect(compose).toContain('build: ../../services/billing-api');
  });

  it('builds a group as one container from the folder of the group', async () => {
    const compose = (await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]))).read(COMPOSE)!;
    expect(compose).toContain('build: ../../services/core');
    // The program of the workload reads HOST; a service on its own listens everywhere already.
    expect(compose.split('HOST: "0.0.0.0"')).toHaveLength(2);
    expect(compose.slice(compose.indexOf('build: ../../services/core'))).toContain('HOST: "0.0.0.0"');
    expect(compose).not.toContain('build: ../../services/billing-api');
  });
});
