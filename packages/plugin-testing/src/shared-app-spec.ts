import type { ProjectSpecification } from '@genara-io/model';
import { ACTORS, actor, connectionsOf, ep, ev, fn, workloadsOf } from './connections.js';
import { MINI_SPEC } from './mini-spec.js';

const stamps = { createdAt: new Date(Date.UTC(2026, 0, 1)), updatedAt: new Date(Date.UTC(2026, 0, 1)) };

/**
 * The workload `shop` with the services orders, billing and catalog, and mailer as an app of its own. World lists, reads
 * and places orders. To place one calls billing's charge, which only the app itself calls, and both functions called
 * `reserve`. Charge calls mailer, and mailer reads the invoices. Nobody calls catalog's endpoint yet.
 */
export function buildSharedAppSpec(change: (spec: ProjectSpecification) => void = () => undefined): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  const service = (id: string) => ({ ...stamps, id, name: id, description: `Service ${id}.` });
  const endpoint = (id: string, serviceId: string, name: string, method: string, path: string, extra = {}) => ({ [id]: { ...stamps, id, name, method, path, serviceId, ...extra } });
  const run = (id: string, serviceId: string, name: string, extra = {}) => ({ [id]: { ...stamps, id, name, serviceId, ...extra } });
  const field = (parentDataTypeId: string, name: string, dataTypeId: string) => ({ [`${parentDataTypeId}-${name}`]: { ...stamps, id: `${parentDataTypeId}-${name}`, name, parentDataTypeId, dataTypeId, isRequired: true } });
  const parts = {
    services: { orders: service('orders'), billing: service('billing'), catalog: service('catalog'), mailer: service('mailer') },
    dataTypes: { ...spec.dataTypes, order: { ...stamps, id: 'order', name: 'Order', isPredefined: false }, charge: { ...stamps, id: 'charge', name: 'Charge', isPredefined: false } },
    fields: { ...spec.fields, ...field('order', 'id', 'dt-string'), ...field('order', 'total', 'dt-number'), ...field('charge', 'total', 'dt-number') },
    endpoints: {
      ...endpoint('orders-list', 'orders', 'list', 'GET', '/'),
      ...endpoint('orders-get', 'orders', 'get', 'GET', '/:id'),
      ...endpoint('orders-place', 'orders', 'place', 'POST', '/', { bodyDatatypeId: 'order' }),
      ...endpoint('billing-list', 'billing', 'list', 'GET', '/invoices'),
      ...endpoint('billing-charge', 'billing', 'charge', 'POST', '/charges', { bodyDatatypeId: 'order' }),
      ...endpoint('catalog-get', 'catalog', 'get', 'GET', '/items/:id'),
      ...endpoint('mailer-send', 'mailer', 'send', 'POST', '/send', { bodyDatatypeId: 'order' }),
      ...endpoint('mailer-digest', 'mailer', 'digest', 'POST', '/digest'),
    },
    endpointResponseDataTypeAssociations: { 'charge-200': { ...stamps, id: 'charge-200', endpointId: 'billing-charge', httpStatusCode: 200, dataTypeId: 'charge' } },
    functions: {
      ...run('billing-reserve', 'billing', 'reserve', { inputDataTypeId: 'order' }),
      ...run('catalog-reserve', 'catalog', 'reserve', { inputDataTypeId: 'order' }),
    },
    events: { placed: { ...stamps, id: 'placed', name: 'order.placed', payloadDataTypeId: 'order' } },
    variables: { currency: { ...stamps, id: 'currency', name: 'CURRENCY', kind: 'plaintext', value: 'EUR' } },
    variableServiceAssociations: Object.fromEntries(['orders', 'billing'].map((serviceId) => [`currency-${serviceId}`, { ...stamps, id: `currency-${serviceId}`, serviceId, variableId: 'currency' }])),
    actors: ACTORS,
    connections: connectionsOf(
      [actor('world'), ep('orders-list')],
      [actor('world'), ep('orders-get')],
      [actor('world'), ep('orders-place')],
      [actor('world'), ep('mailer-digest')],
      [ep('orders-place'), ep('billing-charge')],
      [ep('orders-place'), fn('billing-reserve')],
      [ep('orders-place'), fn('catalog-reserve')],
      [ep('orders-place'), ev('placed')],
      [ev('placed'), fn('catalog-reserve')],
      [ep('billing-charge'), ep('mailer-send')],
      [ep('mailer-digest'), ep('billing-list')],
    ),
    workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'billing', 'catalog'] }]),
  };
  Object.assign(spec, parts);
  change(spec);
  return spec;
}
