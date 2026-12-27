import type { PluginContext } from '@genara-io/plugin-sdk';
import { actor, connectionsOf, ep } from '@genara-io/plugin-testing';
import { buildAccessSpec } from '@genara/nestjs/tests/access-fixture';

type Spec = PluginContext['specData'];

const at = new Date('2026-01-01T00:00:00.000Z');
const rows = (entries: Record<string, object>): Record<string, never> => Object.fromEntries(Object.entries(entries).map(([id, row]) => [id, { createdAt: at, updatedAt: at, id, ...row }])) as never;
const text = { dataTypeId: 'dt-string', isRequired: true };

/** The routes of the access fixture, and on top of them types, enums and rules: whatever a document has to show. */
export function buildDocumentSpec(): Spec {
  return buildAccessSpec((spec) => {
    Object.assign(spec.dataTypes, rows({
      'dt-string': { name: 'STRING', isPredefined: true },
      'dt-integer': { name: 'INTEGER', isPredefined: true },
      'dt-number': { name: 'NUMBER', isPredefined: true },
      'dt-new': { name: 'NewOrder', description: 'What a customer orders.' },
      'dt-line': { name: 'OrderLine' },
      'dt-order': { name: 'Order' },
      'dt-filter': { name: 'OrderFilter' },
    }));
    spec.enums = rows({
      'en-state': { name: 'OrderState', kind: 'string', members: [{ name: 'Open', value: 'open' }, { name: 'InTransit', value: 'in-transit' }, { name: 'Closed', value: 'closed' }] },
      'en-priority': { name: 'Priority', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] },
    });
    Object.assign(spec.fields, rows({
      'n-email': { ...text, name: 'customer_email', parentDataTypeId: 'dt-new', constraints: { format: 'email', maxLength: 120 } },
      'n-code': { ...text, name: 'code', parentDataTypeId: 'dt-new', constraints: { pattern: '^[A-Z]{3}$' }, description: 'Three capitals.' },
      'n-note': { ...text, name: 'note', parentDataTypeId: 'dt-new', isRequired: false },
      'n-priority': { name: 'priority', dataTypeId: 'dt-integer', isRequired: true, parentDataTypeId: 'dt-new', enumId: 'en-priority' },
      'n-lines': { name: 'lines', dataTypeId: 'dt-line', isRequired: true, isArray: true, parentDataTypeId: 'dt-new', constraints: { minItems: 1, maxItems: 20 } },
      'l-sku': { ...text, name: 'sku', parentDataTypeId: 'dt-line' },
      'l-quantity': { name: 'quantity', dataTypeId: 'dt-integer', isRequired: true, parentDataTypeId: 'dt-line', constraints: { minimum: 1, maximum: 99 } },
      'o-id': { ...text, name: 'order_id', parentDataTypeId: 'dt-order' },
      'o-state': { ...text, name: 'state', parentDataTypeId: 'dt-order', enumId: 'en-state' },
      'q-size': { name: 'page_size', dataTypeId: 'dt-integer', isRequired: false, parentDataTypeId: 'dt-filter', constraints: { minimum: 1, maximum: 100 } },
      'q-state': { ...text, isRequired: false, name: 'state', parentDataTypeId: 'dt-filter', enumId: 'en-state' },
    }));
    const endpoint = (id: string, method: string, path: string, serviceId: string, more: object) => ({ name: id, method, path, serviceId, ...more });
    Object.assign(spec.endpoints, rows({
      listOrders: endpoint('listOrders', 'GET', '/orders', 'orders', { queryParamDatatypeId: 'dt-filter' }),
      createOrder: endpoint('createOrder', 'POST', '/orders', 'orders', { bodyDatatypeId: 'dt-new' }),
      browse: endpoint('browse', 'GET', '/browse', 'catalog', { queryParamDatatypeId: 'dt-filter' }),
    }));
    Object.assign(spec.connections, Object.fromEntries(Object.entries(connectionsOf([actor('signed'), ep('createOrder')])).map(([id, connection]) => [`more-${id}`, { ...connection, id: `more-${id}` }])));
    spec.endpointResponseDataTypeAssociations = rows({
      'r-list': { endpointId: 'listOrders', dataTypeId: 'dt-order', httpStatusCode: 200, isArray: true },
      'r-create': { endpointId: 'createOrder', dataTypeId: 'dt-order', httpStatusCode: 201 },
      'r-browse': { endpointId: 'browse', dataTypeId: 'dt-order', httpStatusCode: 200, isArray: true },
    });
  });
}
