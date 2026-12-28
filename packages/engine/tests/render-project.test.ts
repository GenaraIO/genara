import { describe, expect, it } from 'bun:test';
import type { PluginReference, ProjectSpecification } from '@genara-io/model';
import { pluginManifestV2Schema, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import type { PluginModule } from '@genara-io/plugin-sdk';
import type { LoadedPlugin } from '../src/kernel/apply';
import { MemoryStore } from '../src/kernel/memory-store';
import { listGeneratableServices, pinnedStack, renderProject } from '../src/kernel/render-project';
import { applyRefinements } from '../src/kernel/refinements';

const loaded = (id: string, version: string, apply: PluginModule['apply'], partial: Partial<PluginManifestV2> = {}): LoadedPlugin => ({
  manifest: pluginManifestV2Schema.parse({
    manifestVersion: 2,
    id,
    version,
    displayName: id,
    description: 'test plugin',
    vendor: 'Genara',
    engines: { genara: '^2.0.0' },
    main: 'dist/plugin.js',
    target: 'project',
    ownedPaths: ['**'],
    ...partial,
  }),
  module: { apply },
});

const project = loaded('genara/readme', '1.0.0', (ctx) => ctx.workspace.write('README.md', `# ${ctx.specData.name}\n`));
const perService = loaded('genara/svc', '2.0.0', (ctx) => ctx.workspace.write(`services/${ctx.serviceId}.txt`, 'x'), {
  target: 'service',
  appliesTo: ['service'],
});

/** The entry of a plugin in a spec that applies to these services. */
const install = (id: string, version: string, serviceIds: string[] = [], extra: Partial<PluginReference> = {}): PluginReference => ({
  id,
  version,
  configuration: {},
  appliesTo: serviceIds.map((serviceId) => ({ type: 'service', id: serviceId })),
  ...extra,
});

const spec = (plugins: PluginReference[]): ProjectSpecification =>
  ({ name: 'demo', slug: 'demo', services: { a: { name: 'a' }, b: { name: 'b' } }, plugins }) as unknown as ProjectSpecification;

describe('renderProject', () => {
  it('takes a pin of the registry id (artifactId) for the plugin, with its scope and configuration', async () => {
    const store = new MemoryStore();
    const pinned: LoadedPlugin = { ...perService, artifactId: 'ns-uuid/svc' };
    const specData = spec([install('ns-uuid/svc', '2.0.0', ['b'])]);
    const result = await renderProject(store, { specData, plugins: [pinned] });
    expect(result.errors).toEqual([]);
    expect(store.list().sort()).toEqual(['.genara/spec.json', 'services/b.txt']);
    expect(pinnedStack(specData, [perService]).errors).toEqual(['ns-uuid/svc: pinned 2.0.0, not among the plugins at hand']);
  });

  it('runs the pins over every generatable service and writes the spec snapshot', async () => {
    const store = new MemoryStore();
    const specData = spec([
      install('genara/readme', '1.0.0'),
      install('genara/svc', '2.0.0', ['a', 'b']),
    ]);
    const result = await renderProject(store, { specData, plugins: [project, perService] });
    expect(result.errors).toEqual([]);
    expect(result.serviceIds).toEqual(['a', 'b']);
    expect(store.list().sort()).toEqual(['.genara/spec.json', 'README.md', 'services/a.txt', 'services/b.txt']);
  });

  it('narrows to the requested services and to the ones a plugin applies to', async () => {
    const store = new MemoryStore();
    const specData = spec([install('genara/svc', '2.0.0', ['b'])]);
    expect((await renderProject(store, { specData, plugins: [perService] })).serviceIds).toEqual(['b']);
    expect((await renderProject(new MemoryStore(), { specData, plugins: [perService], serviceIds: ['a'] })).serviceIds).toEqual([]);
  });

  it('refuses to render when a pin is missing or at another version', async () => {
    const store = new MemoryStore();
    const specData = spec([
      install('genara/readme', '1.1.0'),
      install('genara/gone', '1.0.0'),
    ]);
    const result = await renderProject(store, { specData, plugins: [project] });
    expect(result.errors).toEqual([
      'genara/readme: pinned 1.1.0, found 1.0.0',
      'genara/gone: pinned 1.0.0, not among the plugins at hand',
    ]);
    expect(store.list()).toEqual([]);
  });

  it('copes with a spec without services or plugins', async () => {
    const result = await renderProject(new MemoryStore(), { specData: { name: 'x' } as ProjectSpecification, plugins: [] });
    expect([result.errors, result.serviceIds]).toEqual([[], []]);
  });
});

describe('the helpers', () => {
  it('takes the services a service plugin or a framework applies to, in spec order', () => {
    const framework = loaded('genara/nestjs', '1.0.0', () => undefined, { appliesTo: ['service'], contributes: { runtime: { language: 'typescript', detect: { files: ['package.json'], dependencies: ['@nestjs/core'] } } } } as never);
    const listed = (...plugins: PluginReference[]) => listGeneratableServices(spec(plugins), [project, perService, framework]);
    expect(listed(install('genara/readme', '1.0.0', ['a']))).toEqual([]);
    expect(listed(install('genara/svc', '2.0.0'))).toEqual([]);
    expect(listed(install('genara/svc', '2.0.0', ['b']), install('genara/nestjs', '1.0.0', ['a', 'gone']))).toEqual(['a', 'b']);
    expect(pinnedStack(spec([]), [project]).plugins).toEqual([]);
  });
});

describe('refinements', () => {
  const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
  const withField = (refined: Record<string, string>): ProjectSpecification =>
    ({
      name: 'demo',
      slug: 'demo',
      services: { a: { name: 'a' } },
      dataTypes: {
        DOUBLE: { ...stamps, id: 'DOUBLE', projectId: 'p-1', name: 'DOUBLE', isPredefined: true },
        'dt-order': { ...stamps, id: 'dt-order', name: 'Order', isPredefined: false },
      },
      fields: {
        'f-price': { ...stamps, id: 'f-price', name: 'price', parentDataTypeId: 'dt-order', dataTypeId: 'DOUBLE', isRequired: true },
        'f-gone': { ...stamps, id: 'f-gone', name: 'gone', parentDataTypeId: 'dt-order', dataTypeId: 'DOUBLE', isRequired: true },
      },
      plugins: [install('genara/extended-types', '1.6.0', [], { appliesTo: Object.entries(refined).map(([id, type]) => ({ type: 'field' as const, id, configuration: { type } })) })],
    }) as unknown as ProjectSpecification;

  it('hands a refined field its plugin type and adds the predefined entry, leaving the input untouched', () => {
    const input = withField({ 'f-price': 'MONEY' });
    const refined = applyRefinements(input);

    expect(refined.fields['f-price']!.dataTypeId).toBe('MONEY');
    expect(refined.dataTypes.MONEY).toMatchObject({ id: 'MONEY', name: 'MONEY', isPredefined: true, projectId: 'p-1' });
    expect(refined.fields['f-gone']!.dataTypeId).toBe('DOUBLE');
    expect(input.fields['f-price']!.dataTypeId).toBe('DOUBLE');
    expect(input.dataTypes.MONEY).toBeUndefined();
  });

  it('reuses a predefined entry of that name, wherever it is keyed', () => {
    const input = withField({ 'f-price': 'MONEY' });
    input.dataTypes['dt-money'] = { ...stamps, id: 'dt-money', name: 'MONEY', isPredefined: true } as never;

    const refined = applyRefinements(input);

    expect(refined.fields['f-price']!.dataTypeId).toBe('dt-money');
    expect(Object.keys(refined.dataTypes)).not.toContain('MONEY');
  });

  it('returns the same spec when nothing is refined, and leaves the other fields when one is gone', () => {
    const none = withField({});
    expect(applyRefinements(none)).toBe(none);
    const stale = applyRefinements(withField({ 'f-missing': 'MONEY' }));
    expect(stale.fields['f-price']!.dataTypeId).toBe('DOUBLE');
  });

  it('skips a field whose stored type is unknown', () => {
    const input = withField({ 'f-price': 'MONEY' });
    delete input.dataTypes.DOUBLE;
    expect(applyRefinements(input).fields['f-price']!.dataTypeId).toBe('DOUBLE');
  });

  it('renders with the refined type and writes the refined spec, while the pins stay as they were', async () => {
    const seen: string[] = [];
    const reader = loaded('genara/extended-types', '1.6.0', (ctx) => {
      seen.push(ctx.specData.fields['f-price']!.dataTypeId);
    });
    const store = new MemoryStore();
    const result = await renderProject(store, { specData: withField({ 'f-price': 'MONEY' }), plugins: [reader] });

    expect(result.errors).toEqual([]);
    expect(seen).toEqual(['MONEY']);
  });
});
