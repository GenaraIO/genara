import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { actor, connectionsOf, ep, ev, fn } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { topicsOf } from '../src/flows';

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

describe('topicsOf', () => {
  it('names the events a service sends and the ones it receives, as its connections draw them', () => {
    const spec = withEvents();

    expect(topicsOf(spec, 'svc-api')).toEqual({ published: ['invoice.created'], consumed: [] });
    expect(topicsOf(spec, 'svc-audit')).toEqual({ published: ['audit.logged'], consumed: ['invoice.created'] });
  });

  it('is empty for a service no connection touches', () => {
    expect(topicsOf(withEvents(), 'svc-other')).toEqual({ published: [], consumed: [] });
  });
});
