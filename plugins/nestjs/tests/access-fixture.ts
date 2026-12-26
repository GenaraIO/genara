import type { PluginContext } from '@genara-io/plugin-sdk';
import { ACTORS, actor, connectionsOf, ep, tool } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';

type Spec = PluginContext['specData'];

const now = new Date('2026-01-01T00:00:00.000Z');

/** orders with a route per kind of caller, `Billing Service` that calls one of them, and catalog, which has public routes only. */
export function buildAccessSpec(change: (spec: Spec) => void = () => undefined): Spec {
  const spec = structuredClone(MINI_SPEC) as Spec;
  const service = (id: string, name: string) => ({ createdAt: now, updatedAt: now, id, name, description: `${name}.` }) as Spec['services'][string];
  const endpoint = (id: string, method: string, path: string, serviceId: string) =>
    ({ createdAt: now, updatedAt: now, id, name: id, method, path, serviceId }) as Spec['endpoints'][string];
  spec.services = { orders: service('orders', 'orders'), billing: service('billing', 'Billing Service'), catalog: service('catalog', 'catalog') };
  spec.endpoints = Object.fromEntries(
    [
      endpoint('listProducts', 'GET', '/products', 'orders'),
      endpoint('listOrders', 'GET', '/orders', 'orders'),
      endpoint('deleteOrder', 'DELETE', '/orders/:id', 'orders'),
      endpoint('markPaid', 'PUT', '/orders/:id/paid', 'orders'),
      endpoint('exportOrders', 'GET', '/orders/export', 'orders'),
      endpoint('unused', 'GET', '/orders/unused', 'orders'),
      endpoint('hook', 'PUT', '/orders/hook', 'orders'),
      endpoint('charge', 'POST', '/charges', 'billing'),
      endpoint('browse', 'GET', '/browse', 'catalog'),
      endpoint('draft', 'GET', '/draft', 'catalog'),
    ].map((entry) => [entry.id, entry]),
  );
  spec.functions = {};
  spec.actors = { ...ACTORS };
  spec.externalTools = { stripe: { id: 'stripe', name: 'stripe' } } as unknown as Spec['externalTools'];
  spec.connections = connectionsOf(
    [actor('world'), ep('listProducts')],
    [actor('signed'), ep('listOrders')],
    [actor('admin'), ep('deleteOrder')],
    [ep('charge'), ep('markPaid')],
    [actor('admin'), ep('exportOrders')],
    [ep('charge'), ep('exportOrders')],
    [tool('stripe'), ep('hook')],
    [actor('world'), ep('charge')],
    [actor('world'), ep('browse')],
  );
  spec.endpointResponseDataTypeAssociations = {};
  spec.variables = {};
  spec.variableServiceAssociations = {};
  change(spec);
  return spec;
}
