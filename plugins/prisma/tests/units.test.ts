import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, withDatabase, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import postgresqlManifestJson from '@genara/postgresql/plugin.json';
import postgresqlModule from '@genara/postgresql/src/apply';
import { threeServiceSpec } from '@genara/nestjs/tests/fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// MONEY field wanted by genara/extended-types is out of scope here: the apps are what counts.
const withGroups = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []) => {
  // Every service reaches the one database.
  const spec = ['svc-api', 'svc-report', 'svc-web'].reduce((all, id) => withDatabase(all, id, 'billing'), structuredClone(threeServiceSpec()) as unknown as Parameters<typeof withDatabase>[0]);
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  return {
    ...spec,
    workloads: workloadsOf(groups),
    plugins: [
      { id: 'genara/nestjs', version: '0.7.0', configuration: { options: {}, rules: {} } },
      { id: manifest.id, version: manifest.version, configuration: { options: {}, rules: {} }, ...(scope.length > 0 ? { appliesTo: scope.map((id) => ({ type: 'service', id })) } : {}) },
    ],
  } as never;
};

const render = async (specData: never) => {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      { manifest: load(nestManifestJson), module: nestModule },
      { manifest: load(postgresqlManifestJson), module: postgresqlModule },
      { manifest, module },
    ],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/prisma next to groups of services', () => {
  it('writes the client into every app on its own and leaves the app of a group to the monolith plugins', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(store.read('services/web-frontend/prisma/schema.prisma')).not.toBeNull();
    expect(store.read('services/core/prisma/schema.prisma')).toBeNull();
    expect(store.read('services/billing-api/prisma/schema.prisma')).toBeNull();
  });

  it('writes nothing into the root app', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }]));
    expect(store.read('prisma/schema.prisma')).toBeNull();
  });

  it('leaves the apps outside its scope alone', async () => {
    const store = await render(withGroups([], ['svc-web']));
    expect(store.read('services/web-frontend/prisma/schema.prisma')).not.toBeNull();
    expect(store.read('services/billing-api/prisma/schema.prisma')).toBeNull();
  });
});
