import { describe, expect, it } from 'bun:test';
import { buildElementsPatch, draftFrom, formatReach, isTextList, readPaths } from './presentation';
import type { Plugin, PluginElement, PluginManifest } from './types';

describe('plugin option values', () => {
  it('tells a list of texts from the service groups of a serviceGroups option', () => {
    expect(isTextList(['src/', 'test/'])).toBe(true);
    expect(isTextList([{ name: 'app', serviceIds: ['s-1'] }])).toBe(false);
    expect(isTextList('src/')).toBe(false);
    expect(isTextList(undefined)).toBe(false);
  });

  it('reads paths only from a list of texts', () => {
    expect(readPaths({ paths: ['a/'], groups: [{ name: 'app', serviceIds: ['s-1'] }] }, 'paths')).toEqual(['a/']);
    expect(readPaths({ groups: [{ name: 'app', serviceIds: ['s-1'] }] }, 'groups')).toEqual([]);
  });
});

const manifest = { id: 'acme/x', version: '1.0.0', appliesTo: ['service', 'event'], contributes: { options: [{ key: 'folders', label: 'Folders', kind: 'boolean', default: false, initial: true }] } } as unknown as PluginManifest;
const buildPlugin = (updatedAt: string | null, options = {}, appliesTo: PluginElement[] = [], own: PluginManifest = manifest): Plugin => ({ manifest: own, installation: { pluginId: 'acme/x', enabled: updatedAt !== null, config: { options, rules: {} }, appliesTo, updatedAt, version: '1.0.0' } }) as Plugin;
const INSTALLED = '2026-01-01T00:00:00.000Z';

describe('draftFrom', () => {
  it('starts a new installation with the initial value of an option, and shows an old one the default it runs with', () => {
    expect(draftFrom(buildPlugin(null)).options).toEqual({ folders: true });
    expect(draftFrom(buildPlugin(INSTALLED)).options).toEqual({ folders: false });
    expect(draftFrom(buildPlugin(INSTALLED, { folders: true })).options).toEqual({ folders: true });
  });
});

describe('buildElementsPatch', () => {
  const field: PluginElement = { type: 'field', id: 'f1', config: { type: 'acme/email' } };
  const orders: PluginElement = { type: 'service', id: 'orders', config: { options: { folders: true }, rules: { strict: 'warn' } } };
  const billing: PluginElement = { type: 'service', id: 'billing' };
  const plugin = buildPlugin(INSTALLED, {}, [orders, billing, field]);
  const { installation } = plugin;
  const patch = (change: Partial<ReturnType<typeof draftFrom>>) => buildElementsPatch({ ...draftFrom(plugin), ...change }, installation, installation.appliesTo);

  it('is empty without a change, and for the same elements in another order', () => {
    expect(patch({})).toBeUndefined();
    expect(patch({ elements: [field, billing, orders] })).toBeUndefined();
  });

  it('names every element that stays, without the settings nobody changed, and a field with its type', () => {
    expect(patch({ elements: [orders, field] })).toEqual([{ type: 'service', id: 'orders' }, field]);
    expect(patch({ elements: [] })).toEqual([]);
  });

  it('sends the settings of a service that changed, its rules along, and {} for one that has none any more', () => {
    expect(patch({ serviceOptions: { orders: {}, billing: { folders: true } } })).toEqual([
      { type: 'service', id: 'orders', config: { rules: { strict: 'warn' } } },
      { type: 'service', id: 'billing', config: { options: { folders: true } } },
      field,
    ]);
    const plain = buildPlugin(INSTALLED, {}, [{ type: 'service', id: 'orders', config: { options: { folders: true } } }]);
    expect(buildElementsPatch({ ...draftFrom(plain), serviceOptions: {} }, plain.installation, plain.installation.appliesTo)).toEqual([{ type: 'service', id: 'orders', config: {} }]);
  });
});

describe('formatReach', () => {
  const reach = (appliesTo: PluginElement[], own = manifest) => formatReach(buildPlugin(INSTALLED, {}, appliesTo, own), 2);
  it('says where a plugin works', () => {
    expect(reach([{ type: 'service', id: 'a' }, { type: 'service', id: 'b' }])).toBe('All services');
    expect(reach([{ type: 'service', id: 'a' }, { type: 'event', id: 'e' }])).toBe('1 of 2 services · 1 event');
    expect(reach([])).toBe('Nothing selected');
    expect(reach([], { ...manifest, appliesTo: undefined })).toBe('Whole project');
  });
});
