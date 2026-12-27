import type { PluginContext } from '@genara-io/plugin-sdk';
import { connectionsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';

type Spec = PluginContext['specData'];
type Pairs = Parameters<typeof connectionsOf>;

const stamp = (day: number) => ({ createdAt: new Date(Date.UTC(2026, 0, day)), updatedAt: new Date(Date.UTC(2026, 0, day)) });

/**
 * `shop` has orders and a function `update thing` with a wrapper as its input, `audit` a function that takes an order and
 * an endpoint. An event `order.placed` carries an order. No connection is there but those in `pairs`.
 */
export function buildCallsSpec(pairs: Pairs, change: (spec: Spec) => void = () => undefined): Spec {
  const spec = structuredClone(MINI_SPEC) as Spec;
  const text = 'dt-string';
  const dataType = (id: string, name: string, fields: Record<string, string | [string, object]>): void => {
    spec.dataTypes[id] = { ...stamp(1), id, name, isPredefined: false } as Spec['dataTypes'][string];
    for (const [field, value] of Object.entries(fields)) {
      const [dataTypeId, extra] = typeof value === 'string' ? [value, {}] : value;
      spec.fields[`${id}-${field}`] = { ...stamp(1), id: `${id}-${field}`, name: field, parentDataTypeId: id, dataTypeId, isRequired: true, ...extra } as Spec['fields'][string];
    }
  };
  dataType('order', 'Order', { id: text, total: 'dt-number' });
  dataType('patch', 'OrderPatch', { total: ['dt-number', { isRequired: false }] });
  dataType('thing', 'UpdateThingInput', { projectId: text, id: text, dto: 'patch' });
  dataType('odd', 'OddInput', { 'x-id': text, class: text, await: text, Order: 'order' });
  dataType('empty', 'Empty', {});
  spec.services = {
    shop: { ...stamp(1), id: 'shop', name: 'shop', description: 'Shop.' },
    audit: { ...stamp(1), id: 'audit', name: 'audit', description: 'Audit.' },
  } as unknown as Spec['services'];
  const endpoint = (id: string, method: string, path: string, serviceId: string, extra = {}) => ({ ...stamp(1), id, name: id, method, path, serviceId, ...extra });
  spec.endpoints = {
    getOrder: endpoint('getOrder', 'GET', '/orders/:id', 'shop'),
    placeOrder: endpoint('placeOrder', 'POST', '/orders', 'shop', { bodyDatatypeId: 'order' }),
    patchOrder: endpoint('patchOrder', 'PATCH', '/projects/:projectId/orders/:id', 'shop', { bodyDatatypeId: 'patch' }),
    writeLog: endpoint('writeLog', 'POST', '/log', 'audit', { bodyDatatypeId: 'order' }),
  } as unknown as Spec['endpoints'];
  const fn = (id: string, day: number, name: string, serviceId: string, extra = {}) => ({ ...stamp(day), id, name, description: `${name}.`, serviceId, ...extra });
  spec.functions = {
    update: fn('update', 2, 'update thing', 'shop', { inputDataTypeId: 'thing', outputDataTypeId: 'order' }),
    record: fn('record', 2, 'record', 'audit', { inputDataTypeId: 'order' }),
  } as unknown as Spec['functions'];
  spec.events = { placed: { ...stamp(1), id: 'placed', name: 'order.placed', payloadDataTypeId: 'order' } } as unknown as Spec['events'];
  spec.connections = connectionsOf(...pairs);
  change(spec);
  return spec;
}

/** Another function of the model, with what its input is. */
export const addFunction = (spec: Spec, id: string, day: number, name: string, serviceId: string, extra: object = {}): void => {
  spec.functions[id] = { ...stamp(day), id, name, description: '', serviceId, ...extra } as Spec['functions'][string];
};
