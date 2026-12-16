import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';

import {
  buildPathSegments,
  findEndpointResponses,
  resolveDataType,
  resolveEndpoint,
  resolveServiceEndpoints,
  type EndpointSource,
  type SourceEndpoint,
} from '../src/endpoints/index.js';
import { MINI_SPEC } from '../src/testing/mini-spec.js';

const endpoint = (over: Partial<SourceEndpoint> = {}): SourceEndpoint => ({
  name: 'getInvoice',
  method: 'GET',
  path: '/invoices/:id',
  serviceId: 'svc-api',
  ...over,
});

const spec: EndpointSource = {
  dataTypes: {
    'dt-string': { name: 'STRING', isPredefined: true },
    'dt-invoice': { name: 'Invoice', isPredefined: false },
    'dt-key': { name: 'InvoiceKey' },
    'dt-filter': { name: 'InvoiceFilter' },
    'dt-headers': { name: 'TenantHeaders' },
    'dt-upload': { name: 'UploadForm' },
    'dt-problem': { name: 'Problem' },
  },
  fields: {
    'f-1': { name: 'number', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: true },
    'f-2': { name: 'tags', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: false, isArray: true },
    'f-3': { name: 'id', parentDataTypeId: 'dt-key', dataTypeId: 'dt-string', isRequired: true },
  },
  endpoints: {
    'e-get': endpoint({ description: 'One invoice.', pathParamDatatypeId: 'dt-key' }),
    'e-upload': endpoint({ name: 'upload', method: 'PUT', path: '/invoices/:id/upload', formDatatypeId: 'dt-upload', bodyDatatypeId: 'dt-invoice' }),
    'e-all': endpoint({
      name: 'search',
      method: 'POST',
      path: '/invoices/search',
      queryParamDatatypeId: 'dt-filter',
      headerDatatypeId: 'dt-headers',
      bodyDatatypeId: 'dt-invoice',
    }),
    'e-other': endpoint({ name: 'elsewhere', serviceId: 'svc-other' }),
    'e-bare': endpoint({ name: 'download', path: '/files/:name/:version', pathParamDatatypeId: 'dt-gone' }),
  },
  endpointResponseDataTypeAssociations: {
    'r-1': { endpointId: 'e-get', dataTypeId: 'dt-problem', httpStatusCode: 404 },
    'r-2': { endpointId: 'e-get', dataTypeId: 'dt-invoice', httpStatusCode: 201 },
    'r-3': { endpointId: 'e-get', dataTypeId: 'dt-invoice', httpStatusCode: 200, isArray: true },
    'r-4': { endpointId: 'e-get', dataTypeId: 'dt-problem', httpStatusCode: 200 },
    'r-5': { endpointId: 'e-get', dataTypeId: 'dt-gone', httpStatusCode: 500 },
    'r-6': { endpointId: 'e-upload', dataTypeId: 'dt-string' },
    'r-7': { endpointId: 'e-all', dataTypeId: 'dt-problem', httpStatusCode: 422 },
    'r-8': { endpointId: 'e-all', dataTypeId: 'dt-problem', httpStatusCode: 301 },
    'r-9': { endpointId: 'e-other', dataTypeId: 'dt-invoice', httpStatusCode: 200 },
  },
};

describe('buildPathSegments', () => {
  it('splits text and parameters and drops empty segments', () => {
    expect(buildPathSegments('/invoices/:id')).toEqual([{ text: 'invoices' }, { param: 'id' }]);
    expect(buildPathSegments('//a/:customer-id/b:c/')).toEqual([{ text: 'a' }, { param: 'customer-id' }, { text: 'b:c' }]);
    expect(buildPathSegments('/')).toEqual([]);
  });
});

describe('resolveDataType', () => {
  it('resolves a model with its own fields in spec order', () => {
    expect(resolveDataType(spec, 'dt-invoice')).toEqual({
      id: 'dt-invoice',
      name: 'Invoice',
      isPredefined: false,
      fields: [
        { id: 'f-1', name: 'number', dataTypeId: 'dt-string', isRequired: true, isArray: false },
        { id: 'f-2', name: 'tags', dataTypeId: 'dt-string', isRequired: false, isArray: true },
      ],
    });
  });

  it('marks a predefined scalar and gives it no fields', () => {
    expect(resolveDataType(spec, 'dt-string')).toEqual({ id: 'dt-string', name: 'STRING', isPredefined: true, fields: [] });
  });

  it('reads a missing isPredefined as false', () => {
    expect(resolveDataType(spec, 'dt-key')?.isPredefined).toBe(false);
  });

  it('answers undefined for an unset or dangling id', () => {
    expect(resolveDataType(spec, undefined)).toBeUndefined();
    expect(resolveDataType(spec, 'dt-gone')).toBeUndefined();
  });

  it('copes with a spec without records', () => {
    expect(resolveDataType({}, 'dt-invoice')).toBeUndefined();
    expect(resolveDataType({ dataTypes: { x: { name: 'X' } } }, 'x')).toEqual({ id: 'x', name: 'X', isPredefined: false, fields: [] });
  });
});

describe('findEndpointResponses', () => {
  it('keeps the first response per status, skips dangling types and sorts by status', () => {
    const responses = findEndpointResponses(spec, 'e-get');
    expect(responses.map((response) => [response.status, response.dataType.id, response.isArray])).toEqual([
      [200, 'dt-invoice', true],
      [201, 'dt-invoice', false],
      [404, 'dt-problem', false],
    ]);
  });

  it('reads a missing status as 200', () => {
    expect(findEndpointResponses(spec, 'e-upload').map((response) => response.status)).toEqual([200]);
  });

  it('leaves out a response without a data type: it answers without a body (spec 12.1.0)', () => {
    const noBody = { endpointResponseDataTypeAssociations: { r: { endpointId: 'e-drop', httpStatusCode: 204 } } };
    expect(findEndpointResponses(noBody, 'e-drop')).toEqual([]);
  });

  it('answers an empty list without associations', () => {
    expect(findEndpointResponses({}, 'e-get')).toEqual([]);
  });

  it('throws on a status that is no integer from 100 to 599, naming the response', () => {
    for (const status of [99, 600, 200.5, Number.NaN]) {
      const broken: EndpointSource = { ...spec, endpointResponseDataTypeAssociations: { 'r-bad': { endpointId: 'e-get', dataTypeId: 'dt-invoice', httpStatusCode: status } } };
      expect(() => findEndpointResponses(broken, 'e-get')).toThrow(`Response "r-bad" of endpoint "e-get" has the status ${status}; a status is an integer from 100 to 599.`);
    }
    const edges: EndpointSource = {
      ...spec,
      endpointResponseDataTypeAssociations: {
        a: { endpointId: 'e-get', dataTypeId: 'dt-invoice', httpStatusCode: 100 },
        b: { endpointId: 'e-get', dataTypeId: 'dt-invoice', httpStatusCode: 599 },
      },
    };
    expect(findEndpointResponses(edges, 'e-get').map((response) => response.status)).toEqual([100, 599]);
  });
});

describe('resolveEndpoint', () => {
  it('resolves name, method, description, path, inputs and responses', () => {
    const resolved = resolveEndpoint(spec, 'e-get');
    expect(resolved).toMatchObject({
      id: 'e-get',
      serviceId: 'svc-api',
      name: 'getInvoice',
      method: 'GET',
      description: 'One invoice.',
      path: [{ text: 'invoices' }, { param: 'id' }],
    });
    expect(resolved?.inputs.path?.fields.map((field) => field.name)).toEqual(['id']);
    expect(Object.keys(resolved?.inputs ?? {})).toEqual(['path']);
  });

  it('takes the lowest 2xx as success when there are several', () => {
    const resolved = resolveEndpoint(spec, 'e-get');
    expect(resolved?.success).toMatchObject({ status: 200, isArray: true, dataType: { id: 'dt-invoice' } });
    expect(resolved?.others.map((response) => response.status)).toEqual([201, 404]);
  });

  it('has no success without a 2xx and lists the rest, 3xx included, by status', () => {
    const resolved = resolveEndpoint(spec, 'e-all');
    expect(resolved?.success).toBeUndefined();
    expect('success' in (resolved ?? {})).toBe(false);
    expect(resolved?.others.map((response) => response.status)).toEqual([301, 422]);
  });

  it('drops the body when a form is set', () => {
    const resolved = resolveEndpoint(spec, 'e-upload');
    expect(resolved?.inputs.form?.name).toBe('UploadForm');
    expect(resolved?.inputs.body).toBeUndefined();
    expect('body' in (resolved?.inputs ?? {})).toBe(false);
  });

  it('keeps the body without a form, next to query and headers', () => {
    const inputs = resolveEndpoint(spec, 'e-all')?.inputs;
    expect(inputs?.query?.name).toBe('InvoiceFilter');
    expect(inputs?.headers?.name).toBe('TenantHeaders');
    expect(inputs?.body?.name).toBe('Invoice');
    expect(inputs?.form).toBeUndefined();
  });

  it('resolves a predefined scalar response', () => {
    const resolved = resolveEndpoint(spec, 'e-upload');
    expect(resolved?.success).toEqual({
      status: 200,
      isArray: false,
      dataType: { id: 'dt-string', name: 'STRING', isPredefined: true, fields: [] },
    });
  });

  it('keeps path parameters when the path model is missing', () => {
    const resolved = resolveEndpoint(spec, 'e-bare');
    expect(resolved?.path).toEqual([{ text: 'files' }, { param: 'name' }, { param: 'version' }]);
    expect(resolved?.inputs).toEqual({});
    expect(resolved?.others).toEqual([]);
    expect('description' in (resolved ?? {})).toBe(false);
  });

  it('answers undefined for an unknown endpoint', () => {
    expect(resolveEndpoint(spec, 'e-gone')).toBeUndefined();
    expect(resolveEndpoint({}, 'e-get')).toBeUndefined();
  });
});

describe('resolveServiceEndpoints', () => {
  it('lists the endpoints of one service in spec order and filters out the others', () => {
    expect(resolveServiceEndpoints(spec, 'svc-api').map((resolved) => resolved.id)).toEqual(['e-get', 'e-upload', 'e-all', 'e-bare']);
    expect(resolveServiceEndpoints(spec, 'svc-other').map((resolved) => resolved.name)).toEqual(['elsewhere']);
  });

  it('answers an empty list for an unknown service or an empty spec', () => {
    expect(resolveServiceEndpoints(spec, 'svc-none')).toEqual([]);
    expect(resolveServiceEndpoints({}, 'svc-api')).toEqual([]);
  });

  it('takes a validated ProjectSpecification as it is', () => {
    const project: ProjectSpecification = MINI_SPEC;
    const source: EndpointSource = project;
    const resolved = resolveServiceEndpoints(source, 'svc-api');
    expect(resolved.length).toBe(Object.values(MINI_SPEC.endpoints).length);
    for (const entry of resolved) expect(entry.path.length).toBeGreaterThan(0);
  });
});
