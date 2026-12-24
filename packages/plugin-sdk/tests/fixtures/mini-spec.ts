// Copy of @genara-io/plugin-testing/mini-spec, see spec-helpers.ts.
import type { ProjectSpecification } from '@genara-io/model';

const at = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

/** A small but schema-valid v9 specification: one service, two data types, three endpoints. */
export const MINI_SPEC = {
  ...stamps,
  name: 'Billing',
  slug: 'billing',
  description: 'Invoices and customers.',
  variables: {},
  dataTypes: {
    'dt-string': { ...stamps, id: 'dt-string', name: 'STRING', isPredefined: true },
    'dt-number': { ...stamps, id: 'dt-number', name: 'NUMBER', isPredefined: true },
    'dt-boolean': { ...stamps, id: 'dt-boolean', name: 'BOOLEAN', isPredefined: true },
    'dt-invoice': { ...stamps, id: 'dt-invoice', name: 'Invoice', isPredefined: false },
    'dt-customer': { ...stamps, id: 'dt-customer', name: 'Customer', isPredefined: false },
  },
  derivations: {},
  fields: {
    'f-1': { ...stamps, id: 'f-1', name: 'invoiceNumber', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: true },
    'f-2': { ...stamps, id: 'f-2', name: 'amount', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-number', isRequired: true },
    'f-3': { ...stamps, id: 'f-3', name: 'tags', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: false, isArray: true },
    'f-4': { ...stamps, id: 'f-4', name: 'displayName', parentDataTypeId: 'dt-customer', dataTypeId: 'dt-string', isRequired: true },
    'f-5': { ...stamps, id: 'f-5', name: 'active', parentDataTypeId: 'dt-customer', dataTypeId: 'dt-boolean', isRequired: true },
  },
  services: {
    'svc-api': {
      ...stamps,
      id: 'svc-api',
      name: 'billing-api',
      description: 'The billing API.',
    },
  },
  events: {},
  endpoints: {
    'e-1': { ...stamps, id: 'e-1', name: 'listInvoices', method: 'GET', path: '/invoices', serviceId: 'svc-api' },
    'e-2': { ...stamps, id: 'e-2', name: 'createInvoice', method: 'POST', path: '/invoices', serviceId: 'svc-api', bodyDatatypeId: 'dt-invoice' },
    'e-3': { ...stamps, id: 'e-3', name: 'getCustomer', method: 'GET', path: '/customers/:id', serviceId: 'svc-api', pathParamDatatypeId: 'dt-customer' },
  },
  functions: {},
  actors: {
    world: { name: 'World', identity: { kind: 'public' } },
    signed: { name: 'Signed in', identity: { kind: 'authenticated' } },
    admin: { name: 'Admin', identity: { kind: 'role', role: 'admin' } },
    customer: { name: 'Customer', identity: { kind: 'role', role: 'customer' } },
  },
  connections: {},
  flows: {},
  variableServiceAssociations: {},
  endpointResponseDataTypeAssociations: {},
} as unknown as ProjectSpecification;
