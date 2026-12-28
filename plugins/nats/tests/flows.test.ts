import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { actor, connectionsOf, ep, ev, fn } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { nameApp, nameSubject, streamOf } from '../src/flows';
import { listFlows } from './events-spec';

// auth-service emits user.deleted, pat-service consumes it; a connection from an actor and one dangling event are ignored.
export function withEvents(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  spec.services = {
    'svc-auth': { id: 'svc-auth', name: 'auth-service' },
    'svc-pat': { id: 'svc-pat', name: 'pat-service' },
  } as ProjectSpecification['services'];
  spec.endpoints = { 'e-del': { id: 'e-del', name: 'delete', method: 'DELETE', path: '/account', serviceId: 'svc-auth' } } as ProjectSpecification['endpoints'];
  spec.functions = { 'p-clean': { id: 'p-clean', name: 'clean', description: 'x', serviceId: 'svc-pat' } } as ProjectSpecification['functions'];
  spec.events = {
    'ev-del': { id: 'ev-del', name: 'user.deleted', payloadDataTypeId: 'dt-string' },
    'ev-job': { id: 'ev-job', name: 'plugin.job.export', payloadDataTypeId: 'dt-string' },
  } as ProjectSpecification['events'];
  spec.connections = connectionsOf(
    [actor('world'), ep('e-del')],
    [ep('e-del'), ev('ev-del')],
    [ev('ev-del'), fn('p-clean')],
    [actor('world'), ev('ev-del')],
    [ep('e-del'), ev('gone')],
    [fn('missing'), fn('p-clean')],
  );
  return spec;
}

describe('streamOf', () => {
  it.each([
    ['user.deleted', 'USER'],
    ['plugin.job.export', 'PLUGIN_JOB'],
    ['heartbeat', 'HEARTBEAT'],
    ['OrderPlaced', 'ORDER_PLACED'],
    ['order placed', 'ORDER_PLACED'],
  ])('%s lands in %s', (subject, stream) => {
    expect(streamOf(subject)).toBe(stream);
  });
});

describe('names', () => {
  it('keeps what NATS allows', () => {
    expect(['user.deleted', ' a  b.* ', 'x..y.'].map(nameSubject)).toEqual(['user.deleted', 'a-b.-', 'x.y']);
    expect(nameApp('shop & co')).toBe('shop-co');
  });
});

describe('eventFlows', () => {
  it('leaves out the events another plugin carries', () => {
    expect(listFlows(withEvents(), ['ev-job'])).toEqual([]);
  });

  it('reads senders and receivers from the connections into and out of an event', () => {
    expect(listFlows(withEvents())).toEqual([{ subject: 'user.deleted', stream: 'USER', senders: ['auth-service'], receivers: [{ service: 'pat-service', durable: 'pat-service' }] }]);
  });

  it('names a service by its id when the service is gone', () => {
    const spec = withEvents();
    delete (spec.services as Record<string, unknown>)['svc-pat'];
    expect(listFlows(spec)[0]!.receivers).toEqual([{ service: 'svc-pat', durable: 'svc-pat' }]);
  });

  it('gives a sender that reads its own event back a durable too, so a restart loses none', () => {
    const spec = withEvents();
    (spec.functions as Record<string, { serviceId: string }>)['p-clean']!.serviceId = 'svc-auth';
    expect(listFlows(spec)[0]!.receivers).toEqual([{ service: 'auth-service', durable: 'auth-service' }]);
  });

  it('has nothing to say about a spec without event connections', () => {
    expect(listFlows(structuredClone(MINI_SPEC) as ProjectSpecification)).toEqual([]);
  });
});
