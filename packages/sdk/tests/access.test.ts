import { describe, expect, it } from 'bun:test';

import { collectProtectedEndpoints, WORLD_ACTOR_REF, type AccessRule, type AccessSource } from '../src/endpoints/index.js';

const rule = (endpointId: string, actorType: string, actorRef: string, allowed = true): AccessRule => ({ endpointId, actorType, actorRef, allowed });

const buildSpec = (rules: AccessRule[]): AccessSource => ({
  services: { 'svc-api': { name: 'billing-api' }, 'svc-web': { name: 'web-frontend' } },
  endpoints: {
    'e-list': { method: 'GET', path: '/invoices', serviceId: 'svc-api' },
    'e-create': { method: 'POST', path: '/invoices', serviceId: 'svc-api' },
    'e-get': { method: 'GET', path: '/invoices/:id', serviceId: 'svc-api' },
    'e-other': { method: 'GET', path: '/pages', serviceId: 'svc-web' },
  },
  accessControlAllowList: Object.fromEntries(rules.map((entry, index) => [`acl-${index}`, entry])),
});

describe('collectProtectedEndpoints', () => {
  it('names actors, roles and any-token per endpoint, sorted by path then method, and skips other services', () => {
    const spec = buildSpec([
      rule('e-create', 'SERVICE', 'svc-web'),
      rule('e-create', 'NAMED_ACTOR', 'partner-portal'),
      rule('e-create', 'SERVICE', 'svc-web'),
      rule('e-create', 'ROLE', 'sales'),
      rule('e-create', 'ROLE', 'admin'),
      rule('e-list', 'AUTHENTICATED', '*'),
      rule('e-other', 'ROLE', 'admin'),
    ]);
    expect(collectProtectedEndpoints(spec, 'svc-api')).toEqual([
      { endpointId: 'e-list', method: 'GET', path: '/invoices', actors: [], roles: [], authenticated: true },
      { endpointId: 'e-create', method: 'POST', path: '/invoices', actors: ['partner-portal', 'web-frontend'], roles: ['admin', 'sales'], authenticated: false },
    ]);
  });

  it('leaves an endpoint World may call public, whatever else it names', () => {
    const spec = buildSpec([rule('e-list', 'NAMED_ACTOR', WORLD_ACTOR_REF), rule('e-list', 'ROLE', 'admin'), rule('e-list', 'AUTHENTICATED', '*', false)]);
    expect(collectProtectedEndpoints(spec, 'svc-api')).toEqual([]);
  });

  it('protects with the deny-all marker and grants nobody; other denied entries do nothing', () => {
    const spec = buildSpec([
      rule('e-get', 'AUTHENTICATED', '*', false),
      rule('e-list', 'ROLE', 'admin', false),
      rule('e-list', 'NAMED_ACTOR', WORLD_ACTOR_REF, false),
    ]);
    expect(collectProtectedEndpoints(spec, 'svc-api')).toEqual([
      { endpointId: 'e-get', method: 'GET', path: '/invoices/:id', actors: [], roles: [], authenticated: false },
    ]);
  });

  it('keeps an endpoint closed when its only entry names a missing service or an unknown actor type', () => {
    const spec = buildSpec([rule('e-get', 'SERVICE', 'svc-gone'), rule('e-list', 'TOOL', 'tool-1')]);
    expect(collectProtectedEndpoints(spec, 'svc-api').map(({ endpointId, actors }) => [endpointId, actors])).toEqual([
      ['e-list', []],
      ['e-get', []],
    ]);
  });

  it('reads an empty spec as nothing to protect', () => {
    expect(collectProtectedEndpoints({}, 'svc-api')).toEqual([]);
  });
});
