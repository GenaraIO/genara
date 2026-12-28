import { describe, expect, it } from 'bun:test';
import type { ElementRef, PluginReference, ProjectSpecification } from '@genara-io/model';
import type { AppliedPluginInfo } from '../src/context.js';
import { appliesTo, listElements, listServiceBrokers, listUnservedEvents, readElementConfig, referenceOf } from '../src/elements.js';
import { pluginManifestV2Schema } from '../src/manifest.js';
import { connectionsOf, ep, ev, fn, install } from './fixtures/spec-helpers.js';

const manifest = (id: string, contributes: Record<string, unknown>) =>
  pluginManifestV2Schema.parse({
    manifestVersion: 2,
    id,
    version: '1.0.0',
    displayName: id,
    description: 'test double',
    vendor: 'Genara',
    engines: { genara: '^2.0.0' },
    main: 'src/apply.ts',
    target: 'project',
    appliesTo: ['service', 'event'],
    contributes,
  });

const PIN = '0b6f2a3e-4c5d-4e6f-8a7b-000000000001/kafka';
const kafka: AppliedPluginInfo = {
  id: 'genara/kafka',
  artifactId: PIN,
  version: '1.0.0',
  manifest: manifest('genara/kafka', {
    messaging: { name: 'Kafka', variables: ['KAFKA_BROKERS'] },
    options: [
      { key: 'port', label: 'Port', kind: 'number', default: 1, min: 1, max: 9 },
      { key: 'debug', label: 'Debug', kind: 'boolean', default: false },
    ],
  }),
};
const nats: AppliedPluginInfo = { id: 'genara/nats', version: '1.0.0', manifest: manifest('genara/nats', { messaging: { name: 'Nats' } }) };
const zod: AppliedPluginInfo = { id: 'genara/zod', version: '1.0.0', manifest: manifest('genara/zod', {}) };

// orders sends `placed` and `paid`, billing receives `placed`; nobody sends `lonely`.
const CONNECTIONS: [ElementRef, ElementRef][] = [
  [ep('place'), ev('placed')],
  [ep('place'), ev('paid')],
  [ev('placed'), fn('charge')],
];

const buildContext = (plugins: PluginReference[], applied = [zod, nats, kafka]) => ({
  specData: {
    services: { orders: { name: 'orders' }, billing: { name: 'billing' } },
    endpoints: { place: { serviceId: 'orders' } },
    functions: { charge: { serviceId: 'billing' } },
    events: { placed: { name: 'order-placed' }, paid: { name: 'invoice-paid' }, lonely: { name: 'lonely' } },
    connections: connectionsOf(...CONNECTIONS),
    plugins,
  } as unknown as ProjectSpecification,
  plugins: { has: (id: string) => applied.some((info) => info.id === id), get: (id: string) => applied.find((info) => info.id === id), all: () => applied },
});

describe('listElements', () => {
  it('finds the entry of a plugin by its path or its pin, and lists one type of what it names', () => {
    for (const id of ['genara/kafka', PIN]) {
      const ctx = buildContext([install(id, { event: ['placed'], service: ['orders'] })]);
      expect(referenceOf(ctx, 'genara/kafka')?.id).toBe(id);
      expect(listElements(ctx, 'genara/kafka', 'event')).toEqual(['placed']);
      expect(appliesTo(ctx, 'genara/kafka', 'service', 'orders')).toBe(true);
      expect(appliesTo(ctx, 'genara/kafka', 'service', 'placed')).toBe(false);
    }
  });

  it('gives none for an empty entry and for a plugin the project does not have', () => {
    expect(listElements(buildContext([install('genara/kafka')]), 'genara/kafka', 'event')).toEqual([]);
    expect(listElements(buildContext([]), 'genara/kafka', 'event')).toEqual([]);
  });
});

describe('readElementConfig', () => {
  const entry = install('genara/kafka', { service: ['billing'] }, { configuration: { options: { port: 2 } } });
  const own = { type: 'service' as const, id: 'orders', configuration: { options: { debug: true } } };
  const ctx = buildContext([{ ...entry, appliesTo: [...entry.appliesTo, own] }]);

  it('lays the settings of the element over the ones of the project and the defaults', () => {
    expect(readElementConfig(ctx, 'genara/kafka', 'service', 'orders').options).toEqual({ port: 2, debug: true });
    expect(readElementConfig(ctx, 'genara/kafka', 'service', 'billing').options).toEqual({ port: 2, debug: false });
  });

  it('refuses a plugin that is not in the stack', () => {
    expect(() => readElementConfig(ctx, 'genara/gin', 'service', 'orders')).toThrow('genara/gin is not in the stack');
  });
});

describe('listServiceBrokers', () => {
  const split = buildContext([install('genara/kafka', { event: ['placed', 'gone'] }), install('genara/nats', { event: ['paid', 'lonely'] })]);

  it('gives a service the broker of every event it sends or receives, side by side', () => {
    expect(listServiceBrokers(split, ['orders'])).toEqual([
      { pluginId: 'genara/kafka', name: 'Kafka', variables: ['KAFKA_BROKERS'], published: ['placed'], consumed: [] },
      { pluginId: 'genara/nats', name: 'Nats', variables: [], published: ['paid'], consumed: [] },
    ]);
  });

  it('leaves out a broker none of the events of a service goes over', () => {
    expect(listServiceBrokers(split, ['billing']).map(({ pluginId, consumed }) => [pluginId, consumed])).toEqual([['genara/kafka', ['placed']]]);
  });

  it('unites the services of one app', () => {
    expect(listServiceBrokers(split, ['orders', 'billing'])[0]).toMatchObject({ published: ['placed'], consumed: ['placed'] });
  });

  it('names the events no broker applies to', () => {
    const ctx = buildContext([install('genara/kafka', { event: ['placed'] })]);
    expect(listUnservedEvents(ctx, ['orders'])).toEqual(['paid']);
    expect(listUnservedEvents(ctx, ['billing'])).toEqual([]);
    expect(listUnservedEvents(split, ['orders'])).toEqual([]);
  });
});
