import { type PluginContext, parseManifestV2 } from '@genara-io/plugin-sdk';
import { ep, ev, fn, install, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import { buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type EventFlow, eventFlows } from '../src/flows';

export type Spec = PluginContext['specData'];
export type Pairs = Parameters<typeof buildCallsSpec>[0];

export const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const day = (count: number) => ({ createdAt: new Date(Date.UTC(2026, 0, count)), updatedAt: new Date(Date.UTC(2026, 0, count)) });

const PAIRS: Pairs = [
  [ep('placeOrder'), ev('placed')], [ep('placeOrder'), ev('note')], [ep('getOrder'), ev('closed')], [ev('placed'), fn('record')], [ev('placed'), ep('writeLog')],
  [ev('again'), fn('recordAgain')], [ev('note'), fn('readNote')], [ev('closed'), fn('close')], [fn('readNote'), ev('closed')],
];

/**
 * `shop` sends from its routes, `audit` hands the events to functions and a route, and sends one that it reads itself. Two events are called
 * `order.placed`; `order.noted` lies in the same stream, and it and `ShopClosed` have a text.
 */
export const buildSpec = (pairs = PAIRS, change: (spec: Spec) => void = () => undefined): Spec =>
  buildCallsSpec(pairs, (spec) => {
    const add = (id: string, count: number, extra: object) => (spec.functions[id] = { ...day(count), id, name: id, description: '', serviceId: 'audit', ...extra } as Spec['functions'][string]);
    add('recordAgain', 3, { inputDataTypeId: 'order' });
    add('readNote', 4, { inputDataTypeId: 'dt-string' });
    add('close', 5, {});
    const event = (id: string, count: number, name: string, extra: object = {}) => (spec.events[id] = { ...day(count), id, name, ...extra } as Spec['events'][string]);
    event('again', 2, 'order.placed', { payloadDataTypeId: 'order' });
    event('note', 3, 'order.noted', { payloadDataTypeId: 'dt-string' });
    event('closed', 4, 'ShopClosed', { payloadDataTypeId: 'dt-string' });
    spec.fields['order-id'] = { ...spec.fields['order-id']!, constraints: { maxLength: 12 } } as Spec['fields'][string];
    change(spec);
  });

/** A project with these plugins and genara/nats behind them. */
export const buildStack = (plugins: StackInput['plugins'], specData: Spec = buildSpec()): StackInput => ({
  plugins: [...plugins, { manifest: load(manifestJson), module }],
  services: Object.keys(specData.services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

/** The flows of a render in which genara/nats applies to these events. */
export const listFlows = (spec: Pick<Spec, 'events'> = buildSpec(), events = Object.keys(spec.events ?? {})): EventFlow[] =>
  eventFlows({ specData: { ...spec, plugins: [install('genara/nats', { event: events })] }, plugins: { get: () => undefined, has: () => false, all: [] } } as never);
