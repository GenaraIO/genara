import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { type PluginContext, type PluginManifestV2, pluginManifestV2Schema } from '@genara-io/plugin-sdk';
import { applyStack, type LoadedPlugin } from '../src/kernel/apply';
import { mergeWorkloads } from '../src/kernel/merge-workloads';
import { stubSpec } from './fixtures/harness';

type Entry = Record<string, unknown>;
type Change = (spec: Record<string, Record<string, Entry>>) => void;

const RUNTIME = { runtime: { language: 'python', detect: { files: ['requirements.txt'] } } } as PluginManifestV2['contributes'];
/** A framework: how it is built and tested plays no part here, so its runtime names only the language. */
const load = (id: string, target: 'service' | 'project', apply: (ctx: PluginContext) => Promise<void> = async () => undefined): LoadedPlugin => ({
  manifest: {
    ...pluginManifestV2Schema.parse({
      manifestVersion: 2, id, version: '1.0.0', displayName: id, description: 'test plugin', vendor: 'Genara',
      engines: { genara: '^2.0.0' }, main: 'dist/plugin.js', target, appliesTo: ['service'], ownedPaths: ['**'],
    }),
    contributes: RUNTIME,
  },
  module: { apply },
});
const PER_SERVICE = load('genara/one', 'service');
const FOR_PROJECT = load('genara/all', 'project');

const pin = (id: string, services: string[], configuration: Record<string, Entry> = {}) => ({
  id, version: '1.0.0', configuration: {},
  appliesTo: services.map((service) => ({ type: 'service', id: service, ...(configuration[service] ? { configuration: configuration[service] } : {}) })),
});
const link = (index: number, from: [string, string], to: [string, string]) => [`c${index}`, { id: `c${index}`, from: { type: from[0], id: from[1] }, to: { type: to[0], id: to[1] } }];

/** The services a, b and c, of which a and b are in the workload `shop`. */
function buildSpec(change: Change = () => undefined, plugins: unknown[] = [pin('genara/one', ['a', 'b', 'c'])]): ProjectSpecification {
  const spec = {
    services: { a: { id: 'a', name: 'Order Desk', description: 'a' }, b: { id: 'b', name: 'billing' }, c: { id: 'c', name: 'mail' } },
    endpoints: {
      'a-list': { id: 'a-list', name: 'list', method: 'GET', path: '/', serviceId: 'a' },
      'b-list': { id: 'b-list', name: 'list', method: 'GET', path: '/invoices/:id', serviceId: 'b' },
      'b-charge': { id: 'b-charge', name: 'charge', method: 'POST', path: '/charges', serviceId: 'b' },
      'c-send': { id: 'c-send', name: 'send', method: 'POST', path: '/send', serviceId: 'c' },
    },
    functions: { 'a-run': { id: 'a-run', name: 'run', serviceId: 'a' }, 'b-run': { id: 'b-run', name: 'run', serviceId: 'b' } },
    variables: { v: { id: 'v', name: 'region', kind: 'plaintext', value: 'eu' } },
    variableServiceAssociations: { va: { id: 'va', serviceId: 'a', variableId: 'v' }, vb: { id: 'vb', serviceId: 'b', variableId: 'v' } },
    relations: { ra: { id: 'ra', serviceId: 'a', from: 'x', to: 'y' }, rb: { id: 'rb', serviceId: 'b', from: 'x', to: 'y' } },
    actors: { world: { id: 'world' } },
    externalTools: { tool: { id: 'tool' } },
    events: { placed: { id: 'placed', name: 'placed' } },
    connections: {},
    workloads: { w: { id: 'w', name: 'shop', serviceIds: ['a', 'b', 'gone'] } },
    plugins,
  };
  change(spec as never);
  return spec as never;
}
const connect = (...calls: [[string, string], [string, string]][]): Change => (spec) => void Object.assign(spec, { connections: Object.fromEntries(calls.map(([from, to], index) => link(index, from, to))) });

describe('a workload of a framework that runs per service', () => {
  it('is one service with the endpoints of its members below their names', () => {
    const { specData, leads, sharedApps } = mergeWorkloads(buildSpec(), [PER_SERVICE])!;
    expect(specData.services).toEqual({ a: { id: 'a', name: 'shop', description: 'One app with Order Desk, billing.' }, c: { id: 'c', name: 'mail' } } as never);
    expect(Object.values(specData.endpoints).map(({ serviceId, name, path }) => [serviceId, name, path])).toEqual([
      ['a', 'list', '/order-desk'],
      ['a', 'billingList', '/billing/invoices/:id'],
      ['a', 'charge', '/billing/charges'],
      ['c', 'send', '/send'],
    ]);
    expect(Object.values(specData.functions).map(({ serviceId, name }) => [serviceId, name])).toEqual([['a', 'run'], ['a', 'billingRun']]);
    expect(Object.keys(specData.variableServiceAssociations)).toEqual(['va']);
    expect(Object.keys(specData.relations!)).toEqual(['ra']);
    expect(specData.workloads).toEqual({});
    expect([...leads]).toEqual([['a', 'a'], ['b', 'a']]);
    expect(sharedApps).toEqual({
      a: {
        parts: [
          { id: 'a', name: 'Order Desk', endpointIds: ['a-list'], functionIds: ['a-run'] },
          { id: 'b', name: 'billing', endpointIds: ['b-list', 'b-charge'], functionIds: ['b-run'] },
        ],
        innerEndpointIds: [],
      },
    });
  });

  it('starts with the oldest service, so one added later renames nothing', () => {
    const date = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
    const { sharedApps, specData } = mergeWorkloads(buildSpec((spec) => { spec.services!.a!.createdAt = date(2); spec.services!.b!.createdAt = date(1); }), [PER_SERVICE])!;
    expect(sharedApps.b!.parts.map(({ id }) => id)).toEqual(['b', 'a']);
    expect(specData.endpoints['b-list']!.name).toBe('list');
    expect(specData.endpoints['a-list']!.name).toBe('orderDeskList');
  });

  it('keeps its own description', () => {
    expect(mergeWorkloads(buildSpec((spec) => void (spec.workloads!.w!.description = 'The shop.')), [PER_SERVICE])!.specData.services.a!.description).toBe('The shop.');
  });

  it('names the endpoints only the app itself calls', () => {
    const listInner = (...calls: Parameters<typeof connect>) => mergeWorkloads(buildSpec(connect(...calls)), [PER_SERVICE])!.sharedApps.a!.innerEndpointIds;
    expect(listInner([['endpoint', 'a-list'], ['endpoint', 'b-charge']])).toEqual(['b-charge']);
    expect(listInner([['function', 'a-run'], ['endpoint', 'b-charge']], [['event', 'placed'], ['endpoint', 'b-list']])).toEqual(['b-charge', 'b-list']);
    for (const outside of [['actor', 'world'], ['externalTool', 'tool'], ['endpoint', 'c-send']] as [string, string][]) {
      expect(listInner([['endpoint', 'a-list'], ['endpoint', 'b-charge']], [outside, ['endpoint', 'b-charge']])).toEqual([]);
    }
    // Callers the model no longer has count for nothing, and calls to others are not the business of the app.
    const gone = [['actor', 'gone'], ['externalTool', 'gone'], ['event', 'gone'], ['endpoint', 'gone'], ['function', 'gone']] as [string, string][];
    expect(listInner(...gone.map((from): [[string, string], [string, string]] => [from, ['endpoint', 'b-charge']]), [['endpoint', 'a-list'], ['endpoint', 'c-send']], [['endpoint', 'a-list'], ['function', 'b-run']], [['endpoint', 'a-list'], ['endpoint', 'gone']])).toEqual([]);
  });

  it('gives a plugin the app once, with own settings only where the members agree', () => {
    const plugins = [
      pin('genara/one', ['a', 'b', 'c']),
      pin('same', ['a', 'b'], { a: { size: 1 }, b: { size: 1 } }),
      pin('other', ['a', 'b', 'c'], { a: { size: 1 }, c: { size: 3 } }),
      { id: 'db', version: '1.0.0', configuration: {}, appliesTo: [{ type: 'database', id: 'a' }] },
    ];
    const merged = mergeWorkloads(buildSpec(undefined, plugins), [PER_SERVICE])!.specData.plugins!;
    expect(merged.map(({ appliesTo }) => appliesTo)).toEqual([
      [{ type: 'service', id: 'a' }, { type: 'service', id: 'c' }],
      [{ type: 'service', id: 'a', configuration: { size: 1 } }],
      [{ type: 'service', id: 'a' }, { type: 'service', id: 'c', configuration: { size: 3 } }],
      [{ type: 'database', id: 'a' }],
    ] as never);
  });

  it('has one value per variable, whose own value differs only in secrets', () => {
    const differ = (kind: string): Change => (spec) => { spec.variables!.v!.kind = kind; spec.variableServiceAssociations!.vb!.overrideValue = 'us'; };
    expect(() => mergeWorkloads(buildSpec(differ('plaintext')), [PER_SERVICE])).toThrow('shop: variable REGION has different values for Order Desk and billing, and an app has one environment');
    for (const kind of ['secret', 'file']) expect(mergeWorkloads(buildSpec(differ(kind)), [PER_SERVICE])).toBeDefined();
    const loose: Change = (spec) => { delete spec.variables!.v!.value; Object.assign(spec.variableServiceAssociations!, { vc: { id: 'vc', serviceId: 'c', variableId: 'v', overrideValue: 'us' }, vd: { id: 'vd', serviceId: 'a', variableId: 'gone' } }); };
    expect(mergeWorkloads(buildSpec(loose), [PER_SERVICE])).toBeDefined();
  });

  it('leaves a member of another framework an app of its own, and a service named twice in its first workload', () => {
    const other = load('genara/two', 'service');
    const mixed = mergeWorkloads(buildSpec((spec) => void (spec.workloads!.w!.serviceIds = ['c', 'a', 'b']), [pin('genara/one', ['a', 'b']), pin('genara/two', ['c'])]), [PER_SERVICE, other])!;
    expect(mixed.sharedApps.c!.parts.map(({ id }) => id)).toEqual(['c']);
    expect(mixed.specData.workloads).toEqual({});
    expect(mixed.specData.services.a!.name).toBe('Order Desk');
    const twice = mergeWorkloads(buildSpec((spec) => void (spec.workloads!.x = { id: 'x', name: 'second', serviceIds: ['b', 'c'] })), [PER_SERVICE])!;
    expect(Object.values(twice.specData.services).map(({ name }) => name)).toEqual(['shop', 'second']);
  });

  it('is left alone where the framework groups by itself, where none runs, and where there is no workload', () => {
    expect(mergeWorkloads(buildSpec(undefined, [pin('genara/all', ['a', 'b'])]), [FOR_PROJECT])).toBeUndefined();
    expect(mergeWorkloads(buildSpec(undefined, []), [PER_SERVICE])).toBeUndefined();
    expect(mergeWorkloads(buildSpec((spec) => void delete spec.workloads), [PER_SERVICE])).toBeUndefined();
  });

  it('survives a spec without the optional parts', () => {
    const bare = buildSpec((spec) => { for (const key of ['functions', 'variables', 'variableServiceAssociations', 'relations', 'connections']) delete spec[key]; });
    const { specData } = mergeWorkloads(bare, [PER_SERVICE])!;
    expect(specData).toMatchObject({ functions: {}, variableServiceAssociations: {} });
    expect('relations' in specData).toBe(false);
  });
});

describe('a render of a workload', () => {
  const run = async (specData: ProjectSpecification) => {
    const seen: PluginContext[] = [];
    const reader = load('genara/one', 'service', async (ctx) => void seen.push(ctx));
    const result = await applyStack({ plugins: [reader], spec: stubSpec(), specData, services: ['a', 'b', 'c'].map((id) => ({ id })) });
    return { seen, result };
  };

  it('runs a plugin once for the app and hands it the parts and the model', async () => {
    const specData = buildSpec();
    const { seen, result } = await run(specData);
    expect(result.errors).toEqual([]);
    expect(seen.map(({ serviceId }) => serviceId)).toEqual(['a', 'c']);
    expect(seen[0]!.sharedApps!.a!.parts).toHaveLength(2);
    expect(seen[0]!.modelData).toBe(specData);
    expect((await run(buildSpec((spec) => void delete spec.workloads))).seen[0]).not.toContainAnyKeys(['sharedApps', 'modelData']);
  });

  it('ends with the reason when the services cannot share an app', async () => {
    const { seen, result } = await run(buildSpec((spec) => void (spec.variableServiceAssociations!.vb!.overrideValue = 'us')));
    expect(seen).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('variable REGION has different values')]);
  });
});
