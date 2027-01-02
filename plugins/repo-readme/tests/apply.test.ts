import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import nestManifestJson from '@genara/nestjs/plugin.json';
import module from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const specData: Partial<ProjectSpecification> = {
  name: 'Billing',
  slug: 'billing',
  description: 'Invoices and customers.',
  services: {
    s2: { id: 's2', name: 'worker' },
    s1: { id: 's1', name: 'billing-api' },
  } as ProjectSpecification['services'],
};

const stack = (overrides: Partial<StackInput> = {}): StackInput => ({
  plugins: [
    { manifest, module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
  ...overrides,
});

describe('genara/repo-readme', () => {
  it('writes README.md and nothing else of its own', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);
    expect(manifest.ownedPaths).toEqual(['README.md']);
    expect(store.read('README.md')).not.toBeNull();
    expect(store.read('renovate.json5')).toBeNull();
  });

  it('lists the services sorted by name, linked to their folder', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const readme = store.read('README.md')!;
    expect(readme).toContain('# Billing');
    expect(readme).toContain('Invoices and customers.');
    expect(readme.indexOf('billing-api')).toBeLessThan(readme.indexOf('worker'));
    expect(readme).toContain('- [billing-api](services/billing-api)');
  });

  it('lists a group of genara/nestjs once, linked to services/<group>, with its services', async () => {
    const store = new MemoryStore();
    const grouped = { ...specData, workloads: workloadsOf([{ name: 'app', serviceIds: ['s1', 's2'] }]), plugins: [{ id: 'genara/nestjs', version: '0.7.0', configuration: { options: {}, rules: {} }, appliesTo: [{ type: 'service', id: 's1' }, { type: 'service', id: 's2' }] }] } as Partial<ProjectSpecification>;
    const nestjs = { manifest: load(nestManifestJson), module: { apply: async () => {} } };
    expect((await runStack(store, stack({ plugins: [nestjs, { manifest, module }], specData: grouped }))).errors).toEqual([]);
    const readme = store.read('README.md')!;
    expect(readme).toContain('- [app](services/app) — billing-api, worker');
    expect(readme).not.toContain('](services/billing-api)');
  });

  it('lists a workload of a framework that runs per service the same way', async () => {
    const store = new MemoryStore();
    const grouped = { ...specData, endpoints: {}, workloads: workloadsOf([{ name: 'app', serviceIds: ['s2', 's1'] }]), plugins: [{ id: 'genara/nestjs', version: '0.7.0', configuration: { options: {}, rules: {} }, appliesTo: [{ type: 'service', id: 's1' }, { type: 'service', id: 's2' }] }] } as Partial<ProjectSpecification>;
    const framework = { manifest: { ...load(nestManifestJson), target: 'service' as const }, module: { apply: async () => {} } };
    expect((await runStack(store, stack({ plugins: [framework, { manifest, module }], specData: grouped }))).errors).toEqual([]);
    expect(store.read('README.md')).toContain('- [app](services/app) — billing-api, worker\n');
  });

  it('says so when there are no services and no description', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ specData: { name: 'Empty', slug: 'empty' } }));
    const readme = store.read('README.md')!;
    expect(readme).toContain('_No services defined yet._');
    expect(readme).not.toContain('undefined');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('rewrites README.md when the name changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    await runStack(store, stack({ specData: { ...specData, name: 'Renamed' } }));

    expect(store.read('README.md')).toContain('# Renamed');
  });
});
