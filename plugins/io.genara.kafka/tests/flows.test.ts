import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { topicsOf } from '../src/flows';

const at = { x: 0, y: 0 };
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

// billing-api publishes invoice.created, audit-api consumes it and publishes audit.logged. An actor, and an event the spec does not know, are ignored.
export function withEvents(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  spec.services = {
    ...spec.services,
    'svc-audit': { ...stamps, id: 'svc-audit', name: 'audit-api', description: 'Audit trail.' },
  } as unknown as ProjectSpecification['services'];
  spec.processes = {
    'p-audit': { ...stamps, id: 'p-audit', name: 'record', description: 'Records the invoice.', serviceId: 'svc-audit' },
  } as unknown as ProjectSpecification['processes'];
  spec.events = {
    'ev-created': { ...stamps, id: 'ev-created', name: 'invoice.created', payloadDataTypeId: 'dt-invoice' },
    'ev-logged': { ...stamps, id: 'ev-logged', name: 'audit.logged', payloadDataTypeId: 'dt-string' },
  } as unknown as ProjectSpecification['events'];
  spec.workflows = {
    'w-1': {
      name: 'Rechnung anlegen',
      elements: {
        a: { type: 'actor', name: 'Nutzer', position: at },
        e: { type: 'endpoint', endpointId: 'e-2', position: at },
        v: { type: 'event', eventId: 'ev-created', eventType: 'intermediate', position: at },
        p: { type: 'process', processId: 'p-audit', position: at },
        r: { type: 'event', eventId: 'ev-logged', eventType: 'end', position: at },
        x: { type: 'event', eventId: 'gone', eventType: 'end', position: at },
      },
      connectors: {
        c1: { originId: 'a', destinationId: 'e' },
        c2: { originId: 'e', destinationId: 'v' },
        c3: { originId: 'v', destinationId: 'p' },
        c4: { originId: 'a', destinationId: 'v' },
        c5: { originId: 'p', destinationId: 'r' },
        c6: { originId: 'e', destinationId: 'x' },
      },
    },
  } as unknown as ProjectSpecification['workflows'];
  return spec;
}

describe('topicsOf', () => {
  it('names the events a service sends and the ones it receives, as its arrows draw them', () => {
    const spec = withEvents();

    expect(topicsOf(spec, 'svc-api')).toEqual({ published: ['invoice.created'], consumed: [] });
    expect(topicsOf(spec, 'svc-audit')).toEqual({ published: ['audit.logged'], consumed: ['invoice.created'] });
  });

  it('is empty for a service no arrow touches', () => {
    expect(topicsOf(withEvents(), 'svc-other')).toEqual({ published: [], consumed: [] });
  });
});
