import type { PluginContext } from '@genara-io/plugin-sdk';
import { actor, connectionsOf, ep, fn } from '@genara-io/plugin-testing';
import { buildAccessSpec } from './access-fixture';

type Spec = PluginContext['specData'];

const now = new Date('2026-01-01T00:00:00.000Z');
const stamps = { createdAt: now, updatedAt: now };

/** `Billing Service` calls shipments of orders: from a route for signed-in callers, from a public one and from a function. */
export function buildClientSpec(change: (spec: Spec) => void = () => undefined): Spec {
  return buildAccessSpec((spec) => {
    const dataType = (id: string, name: string, isPredefined = false) => (spec.dataTypes[id] = { ...stamps, id, name, isPredefined } as Spec['dataTypes'][string]);
    const field = (parentDataTypeId: string, name: string, dataTypeId: string, extra = {}) =>
      (spec.fields[`${parentDataTypeId}-${name}`] = { ...stamps, id: `${parentDataTypeId}-${name}`, name, parentDataTypeId, dataTypeId, isRequired: true, ...extra } as Spec['fields'][string]);
    dataType('dt-date', 'DATE', true);
    dataType('dt-shipment', 'Shipment');
    field('dt-shipment', 'orderId', 'dt-string');
    field('dt-shipment', 'sentAt', 'dt-date');
    dataType('dt-key', 'ShipmentKey');
    field('dt-key', 'id', 'dt-string');
    dataType('dt-filter', 'ShipmentFilter');
    field('dt-filter', 'state', 'dt-string', { isRequired: false });
    field('dt-filter', 'tags', 'dt-string', { isArray: true });
    const endpoint = (id: string, method: string, path: string, serviceId: string, extra = {}) =>
      (spec.endpoints[id] = { ...stamps, id, name: id, method, path, serviceId, ...extra } as Spec['endpoints'][string]);
    endpoint('listShipments', 'GET', '/shipments', 'orders', { queryParamDatatypeId: 'dt-filter' });
    endpoint('createShipment', 'POST', '/shipments', 'orders', { bodyDatatypeId: 'dt-shipment' });
    endpoint('getShipment', 'GET', '/shipments/:id', 'orders', { pathParamDatatypeId: 'dt-key' });
    endpoint('removeShipment', 'DELETE', '/shipments/:id', 'orders', { pathParamDatatypeId: 'dt-key' });
    endpoint('pay', 'POST', '/payments', 'billing');
    spec.functions['nightly'] = { ...stamps, id: 'nightly', name: 'nightly', description: 'Nightly.', serviceId: 'billing' } as Spec['functions'][string];
    const response = (endpointId: string, httpStatusCode: number, extra = {}) => ({ ...stamps, id: `${endpointId}-ok`, endpointId, httpStatusCode, ...extra });
    spec.endpointResponseDataTypeAssociations = {
      list: response('listShipments', 200, { dataTypeId: 'dt-shipment', isArray: true }),
      create: response('createShipment', 201, { dataTypeId: 'dt-shipment' }),
      get: response('getShipment', 200, { dataTypeId: 'dt-shipment' }),
      remove: response('removeShipment', 204),
    } as unknown as Spec['endpointResponseDataTypeAssociations'];
    const calls = connectionsOf(
      [actor('signed'), ep('pay')],
      ...['listShipments', 'createShipment', 'getShipment', 'removeShipment'].map((id) => [ep('pay'), ep(id)] as [ReturnType<typeof ep>, ReturnType<typeof ep>]),
      [ep('charge'), ep('getShipment')],
      [fn('nightly'), ep('listShipments')],
      [ep('charge'), ep('browse')],
    );
    spec.connections = Object.fromEntries([...Object.values(spec.connections), ...Object.values(calls)].map((connection, index) => [`c${index}`, { ...connection, id: `c${index}` }]));
    change(spec);
  });
}

/** `nightly` removes the shipments, no route does: that call is one of the service itself. */
export const removeByFunction = (spec: Spec): void => Object.values(spec.connections).forEach(({ from, to }) => void (to.id === 'removeShipment' && Object.assign(from, fn('nightly'))));

/** No route calls another service any more, only `nightly` does. */
export const callByFunctionOnly = (spec: Spec): void =>
  Object.values(spec.connections).forEach(({ from, to }) => void (from.type === 'endpoint' && to.type === 'endpoint' && Object.assign(from, fn('nightly'))));
