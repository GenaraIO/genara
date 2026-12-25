import { describe, expect, it } from 'bun:test';

import type { ElementRef } from '@genara-io/model';
import { collectProtectedEndpoints, type AccessSource } from '../src/endpoints/index.js';
import { actor, ACTORS, connectionsOf, ep, fn, tool } from './fixtures/spec-helpers.js';

const buildSpec = (pairs: [ElementRef, ElementRef][]): AccessSource & { functions: Record<string, { name: string; description: string; serviceId: string }> } => ({
  services: { 'svc-api': { name: 'billing-api' }, 'svc-web': { name: 'web-frontend' } },
  endpoints: {
    'e-list': { method: 'GET', path: '/invoices', serviceId: 'svc-api' },
    'e-create': { method: 'POST', path: '/invoices', serviceId: 'svc-api' },
    'e-get': { method: 'GET', path: '/invoices/:id', serviceId: 'svc-api' },
    'e-other': { method: 'GET', path: '/pages', serviceId: 'svc-web' },
    'e-page': { method: 'GET', path: '/pages/:id', serviceId: 'svc-web' },
  },
  functions: { 'f-render': { name: 'render', description: '', serviceId: 'svc-web' } },
  actors: ACTORS,
  connections: connectionsOf(...pairs),
  flows: {},
});

describe('collectProtectedEndpoints', () => {
  it('names services, roles and any-token per endpoint, sorted by path then method, and skips other services', () => {
    const spec = buildSpec([
      [ep('e-other'), ep('e-create')],
      [ep('e-page'), ep('e-create')],
      [fn('f-render'), ep('e-create')],
      [actor('sales'), ep('e-create')],
      [actor('admin'), ep('e-create')],
      [actor('signed'), ep('e-list')],
      [actor('admin'), ep('e-other')],
    ]);
    expect(collectProtectedEndpoints(spec, 'svc-api')).toEqual([
      { endpointId: 'e-list', method: 'GET', path: '/invoices', actors: [], roles: [], authenticated: true },
      { endpointId: 'e-create', method: 'POST', path: '/invoices', actors: ['web-frontend'], roles: ['admin', 'sales'], authenticated: false },
      { endpointId: 'e-get', method: 'GET', path: '/invoices/:id', actors: [], roles: [], authenticated: false },
    ]);
  });

  it('leaves an endpoint World may call public, whatever else it names', () => {
    const spec = buildSpec([[actor('world'), ep('e-list')], [actor('admin'), ep('e-list')]]);
    expect(collectProtectedEndpoints(spec, 'svc-api').map((endpoint) => endpoint.endpointId)).toEqual(['e-create', 'e-get']);
  });

  it('closes an endpoint without a caller to everyone', () => {
    const spec = buildSpec([[actor('world'), ep('e-list')], [actor('world'), ep('e-create')]]);
    expect(collectProtectedEndpoints(spec, 'svc-api')).toEqual([
      { endpointId: 'e-get', method: 'GET', path: '/invoices/:id', actors: [], roles: [], authenticated: false },
    ]);
  });

  it('lets a service call its own endpoint when a connection says so', () => {
    expect(collectProtectedEndpoints(buildSpec([[ep('e-other'), ep('e-page')], [actor('world'), ep('e-other')]]), 'svc-web')).toEqual([
      { endpointId: 'e-page', method: 'GET', path: '/pages/:id', actors: ['web-frontend'], roles: [], authenticated: false },
    ]);
  });

  it('keeps an endpoint closed that only a tool calls: no service, role or token is let in', () => {
    const spec = { ...buildSpec([]), externalTools: { 'tool-1': { name: 'stripe' } }, connections: connectionsOf([tool('tool-1'), ep('e-list')]) };
    expect(collectProtectedEndpoints(spec, 'svc-api')[0]).toEqual({ endpointId: 'e-list', method: 'GET', path: '/invoices', actors: [], roles: [], authenticated: false });
  });

  it('reads an empty spec as nothing to protect', () => {
    expect(collectProtectedEndpoints({ endpoints: {}, functions: {}, connections: {} }, 'svc-api')).toEqual([]);
  });
});
