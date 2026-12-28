import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { actor, connectionsOf, ep, ev, fn, install } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { nameEventMethods } from '../src/event-methods';
import { listAppEvents, listTopics } from '../src/flows';

const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

// billing-api publishes invoice.created, audit-api consumes it and publishes audit.logged. An actor, and an event the spec does not know, are ignored.
export function withEvents(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  spec.services = {
    ...spec.services,
    'svc-audit': { ...stamps, id: 'svc-audit', name: 'audit-api', description: 'Audit trail.' },
  } as unknown as ProjectSpecification['services'];
  spec.functions = {
    'p-audit': { ...stamps, id: 'p-audit', name: 'record', description: 'Records the invoice.', serviceId: 'svc-audit' },
  } as unknown as ProjectSpecification['functions'];
  spec.events = {
    'ev-created': { ...stamps, id: 'ev-created', name: 'invoice.created', payloadDataTypeId: 'dt-invoice' },
    'ev-logged': { ...stamps, id: 'ev-logged', name: 'audit.logged', payloadDataTypeId: 'dt-string' },
  } as unknown as ProjectSpecification['events'];
  spec.connections = connectionsOf(
    [actor('world'), ep('e-2')],
    [ep('e-2'), ev('ev-created')],
    [ev('ev-created'), fn('p-audit')],
    [actor('world'), ev('ev-created')],
    [fn('p-audit'), ev('ev-logged')],
    [ep('e-2'), ev('gone')],
  );
  return spec;
}

/** What the plugin reads of a render in which it applies to these events. */
const read = (spec: ProjectSpecification, serviceIds: string[], events = Object.keys(spec.events ?? {})) =>
  listAppEvents({ specData: { ...spec, plugins: [install('genara/kafka', { event: events })] }, plugins: { get: () => undefined } } as never, serviceIds);

describe('listAppEvents', () => {
  it('names the events an app sends and the ones it receives, as its connections draw them', () => {
    const spec = withEvents();
    const api = read(spec, ['svc-api']);
    const audit = read(spec, ['svc-audit']);

    expect(api.published).toEqual([expect.objectContaining({ topic: 'invoice.created', send: 'sendInvoiceCreated' })]);
    expect(api.published[0]!.payload?.name).toBe('Invoice');
    expect(api.consumed).toEqual([]);
    expect(listTopics(audit.published)).toEqual(['audit.logged']);
    expect(listTopics(audit.consumed)).toEqual(['invoice.created']);
  });

  it('leaves out the events another plugin carries', () => {
    expect(read(withEvents(), ['svc-audit'], ['ev-logged'])).toMatchObject({ published: [{ topic: 'audit.logged' }], consumed: [] });
  });

  it('is empty for a service no connection touches', () => {
    expect(read(withEvents(), ['svc-other'])).toEqual({ published: [], consumed: [] });
  });
});

describe('nameEventMethods', () => {
  it('gives every event a method, and an older one keeps its name', () => {
    const event = (day: number, name: string) => ({ name, createdAt: new Date(Date.UTC(2026, 0, day)) });
    const events = { b: event(1, 'order.placed'), c: event(2, 'order-placed') };
    expect([...nameEventMethods({ events } as never)]).toEqual([['b', 'sendOrderPlaced'], ['c', 'sendOrderPlaced2']]);
    expect([...nameEventMethods({ events: { a: event(3, 'order placed'), ...events } } as never)]).toEqual([['b', 'sendOrderPlaced'], ['c', 'sendOrderPlaced2'], ['a', 'sendOrderPlaced3']]);
  });
});
