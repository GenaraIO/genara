import { describe, expect, it } from 'bun:test';
import { listDefaults, listElementPlugins, listJoiningPlugins, listTakenElements, listUnreachable, planElementUpdates, togglePlugin, type ListedElements } from './elements';
import { filterFrameworkPlugins, findServiceFramework, listAddablePlugins, pickDefaultFramework } from './frameworks';
import type { Plugin, PluginManifest } from './types';

const MANIFESTS: Record<string, Partial<PluginManifest>> = {
  nest: { displayName: 'NestJS', category: 'framework', appliesTo: ['service'], contributes: { runtime: { language: 'typescript' } } },
  fastapi: { displayName: 'FastAPI', category: 'framework', appliesTo: ['service'], contributes: { runtime: { language: 'python' } } },
  zod: { appliesTo: ['service'], dependencies: { nest: '^1.0.0' } },
  kafka: { displayName: 'Kafka', appliesTo: ['event'], contributes: { messaging: { name: 'Kafka' } } },
  nats: { displayName: 'NATS', appliesTo: ['event'], contributes: { messaging: { name: 'NATS' } } },
  helm: {},
};

// 'service:orders' is a type and an id.
const parse = (ref: string) => ({ type: ref.split(':')[0], id: ref.split(':')[1] });
const build = (installed: Record<string, string[]>): Plugin[] =>
  Object.entries(MANIFESTS).map(([id, manifest]) => ({
    manifest: { id, version: '1.0.0', description: id, vendor: 'Acme', ...manifest },
    installation: { pluginId: id, enabled: id in installed, config: { options: {}, rules: {} }, appliesTo: (installed[id] ?? []).map(parse), updatedAt: null, version: '1.0.0' },
  })) as Plugin[];

const elements: ListedElements = {
  service: [{ id: 'orders', name: 'orders' }, { id: 'billing', name: 'billing' }],
  event: [{ id: 'placed', name: 'placed' }],
  database: [],
  cronJob: [],
  externalTool: [],
};
const pick = (plugins: Plugin[], id: string) => plugins.find((plugin) => plugin.manifest.id === id)!;
const changes = (plugins: Plugin[], ref: string, selected: string[]) => planElementUpdates(plugins, parse(ref) as never, selected).map(({ pluginId, data }) => [pluginId, data.enabled ?? false, data.appliesTo!.map(({ id }) => id)]);

describe('the choice of plugins for an element', () => {
  const mixed = build({ nest: ['service:orders'], fastapi: ['service:billing'], zod: ['service:orders'], kafka: ['event:placed'] });

  it('starts with what a new installation gets, and shows what another plugin holds', () => {
    expect(listDefaults(pick(mixed, 'nats'), elements, mixed)).toEqual([]);
    expect([...listTakenElements(pick(mixed, 'nats').manifest, mixed)]).toEqual([['event:placed', 'Kafka']]);
    expect([...listTakenElements(pick(mixed, 'nest').manifest, mixed)]).toEqual([['service:billing', 'FastAPI']]);
    expect(listTakenElements(pick(mixed, 'zod').manifest, mixed).size).toBe(0);
    expect([...listUnreachable(pick(mixed, 'zod').manifest, elements.service, mixed)]).toEqual([['service:billing', 'NestJS']]);
    expect(listUnreachable(pick(mixed, 'nest').manifest, elements.service, mixed).size).toBe(0);
  });

  it('offers every plugin of the catalog, the installed ones first, and one broker at a time', () => {
    const offered = listElementPlugins(build({ nats: ['event:placed'] }), 'event');
    expect(offered.map(({ id, exclusive }) => [id, exclusive])).toEqual([['nats', true], ['kafka', true]]);
    expect(togglePlugin(offered, ['kafka'], 'nats')).toEqual(['nats']);
    expect(togglePlugin(offered, ['kafka'], 'kafka')).toEqual([]);
    const services = listElementPlugins(mixed, 'service');
    expect(togglePlugin(services, ['nest'], 'zod')).toEqual(['nest', 'zod']);
  });

  it('lets go of an element before another plugin takes its place, and installs what is new', () => {
    expect(changes(mixed, 'event:placed', ['nats'])).toEqual([['kafka', false, []], ['nats', true, ['placed']]]);
    expect(changes(mixed, 'service:billing', ['nest', 'zod'])).toEqual([['fastapi', false, []], ['nest', false, ['orders', 'billing']], ['zod', false, ['orders', 'billing']]]);
    expect(changes(mixed, 'event:placed', ['kafka'])).toEqual([]);
  });

  it('knows which plugins a new service gets, for the framework it is written in', () => {
    const service = { type: 'service' as const, id: 'new' };
    expect(listJoiningPlugins(mixed, service, elements)).toEqual([]);
    expect(listJoiningPlugins(mixed, service, elements, 'nest')).toEqual(['nest', 'zod']);
    expect(listJoiningPlugins(mixed, service, elements, 'fastapi')).toEqual(['fastapi']);
    const plain = build({ fastapi: [], nest: ['service:orders', 'service:billing'], zod: ['service:orders', 'service:billing'] });
    const joining = listJoiningPlugins(plain, service, elements);
    expect([joining, pickDefaultFramework(plain, joining), pickDefaultFramework(mixed)]).toEqual([['nest', 'zod'], 'nest', 'nest']);
  });

  it('leaves out what the project cannot take, and unticks what a plugin cannot run beside', () => {
    const add = (plugins: Plugin[], id: string, manifest: Partial<PluginManifest>, enabled = false) =>
      [...plugins, { manifest: { id, version: '1.0.0', description: id, vendor: 'Acme', appliesTo: ['service'], ...manifest }, installation: { ...plugins[0]!.installation, pluginId: id, enabled } }] as Plugin[];
    const listIds = (plugins: Plugin[]) => listElementPlugins(plugins, 'service').map(({ id }) => id);
    const fresh = add(add(build({}), 'biome', { conflictsWith: ['prettier'] }), 'prettier', {});
    expect(listIds(fresh)).toEqual(['nest', 'fastapi', 'zod', 'biome', 'prettier']);
    expect(togglePlugin(listElementPlugins(fresh, 'service'), ['nest', 'biome'], 'prettier')).toEqual(['nest', 'prettier']);
    const taken = add(add(build({}), 'biome', { conflictsWith: ['prettier'] }, true), 'prettier', {});
    expect(listIds(add(taken, 'rules', { dependencies: { prettier: '^1.0.0' } }))).toEqual(['biome', 'nest', 'fastapi', 'zod']);
    expect(listIds(add(fresh, 'lost', { dependencies: { gone: '^1.0.0' } }))).not.toContain('lost');
    expect(listIds(add(fresh, 'lost', { dependencies: { gone: '^1.0.0' } }, true))[0]).toBe('lost');
  });

  it('offers a service the plugins of its language only, installed or not', () => {
    const extra: Record<string, Partial<PluginManifest>> = {
      models: { contributes: { modelDeclaration: { language: 'python' } } as never },
      styles: { contributes: { declarationStyles: [{ id: 's', label: 's', description: 's', badge: 's' }] } },
      client: { contributes: { detect: { files: ['package.json'] } } },
      image: {},
    };
    const plugins = [
      ...build({}).map((plugin) => {
        const files = { nest: ['package.json'], fastapi: ['requirements.txt'] }[plugin.manifest.id];
        return files ? { ...plugin, manifest: { ...plugin.manifest, contributes: { runtime: { ...plugin.manifest.contributes!.runtime!, detect: { files } } } } } : plugin;
      }),
      ...Object.entries(extra).map(([id, manifest]) => ({ manifest: { id, version: '1.0.0', description: id, vendor: 'Acme', appliesTo: ['service'], ...manifest }, installation: { ...build({})[0]!.installation, pluginId: id } }) as Plugin),
    ];
    const list = (frameworkId?: string) => filterFrameworkPlugins(plugins, frameworkId).pickable.map(({ id }) => id);
    expect(list('nest')).toEqual(['zod', 'styles', 'client', 'image']);
    expect(list('fastapi')).toEqual(['models', 'image']);
    expect(list()).toEqual(['client', 'image']);
  });

  it('offers a framework only to a service that has none', () => {
    const list = (serviceId: string) => listAddablePlugins(mixed, serviceId).map(({ id }) => id);
    expect(list('billing')).toEqual([]);
    expect(list('gone')).toEqual(['nest', 'fastapi']);
    expect(listAddablePlugins(build({ nest: ['service:orders'] }), 'orders').map(({ id }) => id)).toEqual(['zod']);
  });

  it('finds the framework of a service and the plugins that work with it', () => {
    expect(findServiceFramework(mixed, 'billing')?.id).toBe('fastapi');
    expect(findServiceFramework(mixed, 'gone')).toBeUndefined();
    expect(filterFrameworkPlugins(mixed, 'nest').pickable.map(({ id }) => id)).toEqual(['zod']);
    expect(filterFrameworkPlugins(mixed, 'fastapi').pickable).toEqual([]);
  });
});
