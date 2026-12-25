import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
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

const render = async (specData: Partial<ProjectSpecification>): Promise<MemoryStore> => {
  const store = new MemoryStore();
  const result = await runStack(store, { plugins: [{ manifest, module }, nestjs()], services: [], spec: stubSpec(), specData });
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/gitlab-ci-yml next to groups of services', () => {
  it('triggers one pipeline per app: a group in its folder, the others on their own', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['s1', 's2'] }]));
    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('core:trigger:');
    expect(root).toContain('- services/core/**/*');
    expect(root).toContain('web:trigger:');
    expect(root).not.toContain('billing-api:trigger:');
    expect(store.read('services/core/.gitlab-ci.yml')).toContain('SERVICE_PATH: services/core');
    expect(store.read('services/billing-api/.gitlab-ci.yml')).toBeNull();
  });

  it('puts the pipeline of a group with every service into services/<group> and triggers it on that folder', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['s1', 's2', 's3'] }]));
    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('app:trigger:');
    expect(root).toContain('- services/app/**/*');
    expect(root).toContain('local: services/app/.gitlab-ci.yml');
    expect(store.read('services/app/.gitlab-ci.yml')).toContain('SERVICE_PATH: services/app');
    expect(store.read('ci/app.gitlab-ci.yml')).toBeNull();
  });
});
