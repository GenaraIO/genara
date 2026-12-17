import { describe, expect, test } from 'bun:test';
import { buildAppUnits, ciFileOf, parseManifestV2, type PluginContext } from '@genara-io/plugin-sdk';
import { ciFileOf as pluginCiFileOf, unitsOf } from '../../io.genara.nestjs/src/units';
import nestjsManifestJson from '../../io.genara.nestjs/plugin.json';
import { threeServiceSpec } from '../../io.genara.nestjs/tests/fixture';

// The SDK graph and every per-app plugin work out the apps of a project each on their own (a plugin never imports another's code):
// the two ways must give the same apps, or a plugin writes into a folder the chart does not deploy.
const parsed = parseManifestV2(nestjsManifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));

const ctxFor = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []): PluginContext => {
  const spec = threeServiceSpec();
  return {
    specData: { ...spec, plugins: [{ id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: { groups }, rules: {} }, serviceIds: scope }] },
    plugins: { has: () => true, get: (id: string) => (id === 'genara/nestjs' ? { id, version: '0.7.0', manifest: parsed.manifest } : undefined), all: () => [] },
  } as unknown as PluginContext;
};

describe('the apps of the SDK graph and of the plugins', () => {
  test.each([
    ['no groups', [], []],
    ['a group and the rest', [{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }], []],
    ['a group with every service', [{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }], []],
    ['an unknown id and an empty group', [{ name: 'core', serviceIds: ['svc-api', 'gone'] }, { name: 'none', serviceIds: ['gone'] }], []],
    ['a framework scoped to some services', [{ name: 'app', serviceIds: ['svc-api', 'svc-web'] }], ['svc-api', 'svc-web']],
  ])('%s', (_name, groups, scope) => {
    const ctx = ctxFor(groups, scope);
    const sorted = (units: { name: string; dir: string; serviceIds: string[]; grouped: boolean }[]) => [...units].sort((left, right) => left.name.localeCompare(right.name));
    // The graph also lists the services of other framework plugins as apps of their own; the plugin knows only its own.
    const apps = buildAppUnits(ctx).filter((unit) => scope.length === 0 || unit.serviceIds.every((id) => scope.includes(id)));
    expect(sorted(apps)).toEqual(sorted(unitsOf(ctx)));
  });
});

describe('the pipeline file of an app', () => {
  test('is the same in the SDK and in the plugins', () => {
    for (const unit of [{ name: 'api', dir: 'services/api', serviceIds: ['a'], grouped: false }, { name: 'app', dir: 'services/app', serviceIds: ['a', 'b'], grouped: true }]) {
      expect(ciFileOf(unit)).toBe(pluginCiFileOf(unit));
    }
  });
});

