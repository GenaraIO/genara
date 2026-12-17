import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import { threeServiceSpec } from 'io.genara.nestjs/tests/fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// MONEY field wanted by genara/extended-types is out of scope here: the apps are what counts.
const withGroups = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []) => {
  const spec = structuredClone(threeServiceSpec());
  const stamp = { createdAt: new Date('2026-01-01T00:00:00.000Z'), updatedAt: new Date('2026-01-01T00:00:00.000Z') };
  // web-frontend may call billing-api's createInvoice (e-1); the others are reached by an actor.
  (spec as unknown as { accessControlAllowList: Record<string, unknown> }).accessControlAllowList = {
    'acl-1': { ...stamp, id: 'acl-1', endpointId: 'e-1', actorType: 'SERVICE', actorRef: 'svc-web', allowed: true },
  };
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  return {
    ...spec,
    plugins: [
      { id: 'genara/nestjs', version: '0.2.0', enabled: true, configuration: { options: { groups }, rules: {} }, serviceIds: [] },
      { id: manifest.id, version: manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: scope },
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
    expect(compose).not.toContain('build: ../../services/billing-api');
  });
});
