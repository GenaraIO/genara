import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { eventFlows, streamOf } from '../src/flows';

const at = { x: 0, y: 0 };

// auth-service emits user.deleted, pat-service consumes it; one arrow from an actor and one dangling event are ignored.
export function withEvents(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  spec.services = {
    'svc-auth': { id: 'svc-auth', name: 'auth-service' },
    'svc-pat': { id: 'svc-pat', name: 'pat-service' },
  } as ProjectSpecification['services'];
  spec.endpoints = { 'e-del': { id: 'e-del', name: 'delete', method: 'DELETE', path: '/account', serviceId: 'svc-auth' } } as ProjectSpecification['endpoints'];
  spec.processes = { 'p-clean': { id: 'p-clean', name: 'clean', description: 'x', serviceId: 'svc-pat' } } as ProjectSpecification['processes'];
  spec.events = {
    'ev-del': { id: 'ev-del', name: 'user.deleted', payloadDataTypeId: 'dt-string' },
    'ev-job': { id: 'ev-job', name: 'plugin.job.export', payloadDataTypeId: 'dt-string' },
  } as ProjectSpecification['events'];
  spec.workflows = {
    'w-1': {
      name: 'Konto loeschen',
      elements: {
        a: { type: 'actor', name: 'Nutzer', position: at },
        e: { type: 'endpoint', endpointId: 'e-del', position: at },
        v: { type: 'event', eventId: 'ev-del', eventType: 'intermediate', position: at },
        p: { type: 'process', processId: 'p-clean', position: at },
        x: { type: 'event', eventId: 'gone', eventType: 'end', position: at },
      },
      connectors: {
        c1: { originId: 'a', destinationId: 'e' },
        c2: { originId: 'e', destinationId: 'v' },
        c3: { originId: 'v', destinationId: 'p' },
        c4: { originId: 'a', destinationId: 'v' },
        c5: { originId: 'e', destinationId: 'x' },
        c6: { originId: 'missing', destinationId: 'p' },
      },
    },
  } as unknown as ProjectSpecification['workflows'];
  return spec;
}

describe('streamOf', () => {
  it.each([
    ['user.deleted', 'USER'],
    ['plugin.job.export', 'PLUGIN_JOB'],
    ['heartbeat', 'HEARTBEAT'],
  ])('%s lands in %s', (subject, stream) => {
    expect(streamOf(subject)).toBe(stream);
  });
});

describe('eventFlows', () => {
  it('reads senders and receivers from the arrows into and out of an event', () => {
    expect(eventFlows(withEvents())).toEqual([{ subject: 'user.deleted', stream: 'USER', senders: ['auth-service'], receivers: [{ service: 'pat-service', durable: 'pat-service' }] }]);
  });

  it('names a service by its id when the service is gone', () => {
    const spec = withEvents();
    delete (spec.services as Record<string, unknown>)['svc-pat'];
    expect(eventFlows(spec)[0]!.receivers).toEqual([{ service: 'svc-pat', durable: 'svc-pat' }]);
  });

  it('gives a sender that reads its own event back no durable', () => {
    const spec = withEvents();
    (spec.processes as Record<string, { serviceId: string }>)['p-clean']!.serviceId = 'svc-auth';
    expect(eventFlows(spec)[0]!.receivers).toEqual([{ service: 'auth-service' }]);
  });

  it('has nothing to say about a spec without event arrows', () => {
    expect(eventFlows(structuredClone(MINI_SPEC) as ProjectSpecification)).toEqual([]);
  });
});
