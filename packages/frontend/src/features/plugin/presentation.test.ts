import { describe, expect, it } from 'bun:test';
import { appliesToServices, isTextList, readPaths } from './presentation';
import type { PluginManifest } from './types';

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

describe('appliesToServices', () => {
  const manifest = (extra: Partial<PluginManifest>): PluginManifest =>
    ({ id: 'genara/x', version: '1.0.0', description: '', vendor: 'Genara', ...extra }) as PluginManifest;

  it('takes an old service plugin and a project plugin whose scope names services', () => {
    expect(appliesToServices(manifest({ target: 'service' }))).toBe(true);
    expect(appliesToServices(manifest({ target: 'project', scope: ['service'] }))).toBe(true);
  });

  it('leaves out a project plugin without services in its scope', () => {
    expect(appliesToServices(manifest({ target: 'project' }))).toBe(false);
    expect(appliesToServices(manifest({ target: 'project', scope: ['tool'] }))).toBe(false);
  });
});
