import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import ciManifestJson from '@genara/gitlab-ci-yml/plugin.json';
import ciModule from '@genara/gitlab-ci-yml/src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest: PluginManifestV2 = parsed.manifest;

// The real framework manifests carry the runtime profiles; only their programs are stubbed.
const nestManifest = parseManifestV2({ ...nestManifestJson, dependencies: {}, extends: {}, ownedPaths: ['**'] });
if (!nestManifest.ok) throw new Error('test doubles invalid');

const nestjs = (): LoadedPlugin => ({ manifest: nestManifest.manifest, module: { apply: async () => {} } });

const withGroups = (groups: { name: string; serviceIds: string[] }[]): Partial<ProjectSpecification> => ({
  name: 'Billing',
  services: { s1: { id: 's1', name: 'billing-api' }, s2: { id: 's2', name: 'worker' }, s3: { id: 's3', name: 'web' } } as unknown as ProjectSpecification['services'],
  workloads: workloadsOf(groups),
  plugins: [{ id: 'genara/nestjs', version: '0.2.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }] as never,
});

const render = async (specData: Partial<ProjectSpecification>, nest = nestjs()): Promise<MemoryStore> => {
  const store = new MemoryStore();
  const ci = parseManifestV2(ciManifestJson);
  if (!ci.ok) throw new Error(ci.errors.join('\n'));
  const result = await runStack(store, {
    plugins: [{ manifest: ci.manifest, module: ciModule }, { manifest, module }, nest],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/dockerfile next to groups of services', () => {
  it('writes a Dockerfile and the image jobs per app: a group in its folder, the others on their own', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['s1', 's2'] }]));
    expect(store.read('services/core/Dockerfile')).toContain('distroless/nodejs24');
    expect(store.read('services/web/Dockerfile')).not.toBeNull();
    expect(store.read('services/billing-api/Dockerfile')).toBeNull();
    expect(store.read('services/core/.gitlab-ci.yml')).toContain(':image:amd64":');
  });

  it('puts the Dockerfile of a group with every service into services/<group>, next to its pipeline', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['s1', 's2', 's3'] }]));
    expect(store.read('services/app/Dockerfile')).toContain('distroless/nodejs24');
    expect(store.read('services/app/.gitlab-ci.yml')).toContain(':image:amd64":');
    expect(store.read('Dockerfile')).toBeNull();
  });
});
