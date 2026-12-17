import type { PluginContext } from '@genara-io/plugin-sdk';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';

type ProjectSpecification = PluginContext['specData'];

const now = new Date('2026-01-01T00:00:00.000Z');
const stamps = { createdAt: now, updatedAt: now };
const at = { position: { x: 0, y: 0 } };

/**
 * billing-api (MINI_SPEC) plus web-frontend and reporting. A customer calls web's index and billing's getCustomer, web
 * calls billing's createInvoice and getCustomer, reporting's process calls billing's listInvoices,
 * and billing's createInvoice calls back into reporting's refresh: a cycle between two modules.
 */
export function threeServiceSpec(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  const service = (id: string, name: string) => ({ ...stamps, id, name, description: `${name}.` });
  spec.services['svc-web'] = service('svc-web', 'web-frontend') as ProjectSpecification['services'][string];
  spec.services['svc-report'] = service('svc-report', 'reporting') as ProjectSpecification['services'][string];
  const endpoint = (id: string, name: string, method: string, path: string, serviceId: string, extra = {}) =>
    ({ ...stamps, id, name, method, path, serviceId, ...extra }) as ProjectSpecification['endpoints'][string];
  spec.endpoints['e-web'] = endpoint('e-web', 'index', 'GET', '/', 'svc-web');
  spec.endpoints['e-refresh'] = endpoint('e-refresh', 'refresh', 'POST', '/refresh', 'svc-report', { headerDatatypeId: 'dt-string' });
  spec.processes['p-1'] = { ...stamps, id: 'p-1', name: 'nightlyReport', description: 'Nightly report.', serviceId: 'svc-report' } as ProjectSpecification['processes'][string];

  spec.workflows['wf-1'] = {
    ...stamps,
    id: 'wf-1',
    name: 'Checkout',
    elements: {
      'el-actor': { ...stamps, ...at, type: 'actor', name: 'Customer' },
      'el-web': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-web' },
      'el-e1': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-1' },
      'el-e2': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-2' },
      'el-e3': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-3' },
      'el-refresh': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-refresh' },
      'el-p1': { ...stamps, ...at, type: 'process', processId: 'p-1' },
      'el-missing': { ...stamps, ...at, type: 'endpoint', endpointId: 'e-gone' },
    },
    connectors: {
      'c-1': { ...stamps, originId: 'el-actor', destinationId: 'el-web' },
      'c-2': { ...stamps, originId: 'el-web', destinationId: 'el-e2' },
      'c-3': { ...stamps, originId: 'el-web', destinationId: 'el-e3' },
      'c-4': { ...stamps, originId: 'el-p1', destinationId: 'el-e1' },
      'c-5': { ...stamps, originId: 'el-e2', destinationId: 'el-refresh' },
      'c-6': { ...stamps, originId: 'el-e2', destinationId: 'el-e1' },
      'c-7': { ...stamps, originId: 'el-actor', destinationId: 'el-missing' },
      'c-8': { ...stamps, originId: 'el-gone', destinationId: 'el-e1' },
      'c-9': { ...stamps, originId: 'el-actor', destinationId: 'el-e3' },
    },
  } as unknown as ProjectSpecification['workflows'][string];

  spec.endpointResponseDataTypeAssociations = {
    'era-1': { ...stamps, id: 'era-1', endpointId: 'e-3', httpStatusCode: 200, dataTypeId: 'dt-customer' },
    'era-2': { ...stamps, id: 'era-2', endpointId: 'e-1', httpStatusCode: 200, dataTypeId: 'dt-invoice', isArray: true },
    'era-3': { ...stamps, id: 'era-3', endpointId: 'e-3', httpStatusCode: 404, dataTypeId: 'dt-invoice' },
    'era-4': { ...stamps, id: 'era-4', endpointId: 'e-web', httpStatusCode: 201, dataTypeId: 'dt-unknown' },
  } as unknown as ProjectSpecification['endpointResponseDataTypeAssociations'];
  return spec;
}
