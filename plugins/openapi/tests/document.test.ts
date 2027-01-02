import { describe, expect, it } from 'bun:test';
import type { PluginContext } from '@genara-io/plugin-sdk';
import { buildDocument } from '../src/document';
import { CATALOG_ROUTES, type Document, findErrors, listRoutes, ORDERS_ROUTES, ORDERS_TYPES, readTypes } from './document-cases';
import { buildDocumentSpec } from './document-fixture';

type Spec = PluginContext['specData'];

// The document of a Gin app comes from the model; the running app is tested in plugins/gin of the monorepo.
const build = (spec: Spec, serviceId: string, isChecked: boolean): Document =>
  buildDocument({ specData: spec } as PluginContext, serviceId, { title: serviceId, description: '' }, isChecked) as unknown as Document;

/** The schema of a type `Sample` with these fields, and the whole document around it. */
async function describeFields(fields: Record<string, object>): Promise<{ document: Document; sample: { required?: string[]; properties: Record<string, unknown> } }> {
  const spec = buildDocumentSpec();
  Object.assign(spec.dataTypes, { 'dt-sample': { id: 'dt-sample', name: 'Sample' }, 'dt-date': { id: 'dt-date', name: 'DATE', isPredefined: true }, 'dt-unknown': { id: 'dt-unknown', name: 'UNKNOWN', isPredefined: true } });
  for (const [name, field] of Object.entries(fields)) Object.assign(spec.fields, { [`s-${name}`]: { id: `s-${name}`, name, parentDataTypeId: 'dt-sample', dataTypeId: 'dt-string', isRequired: false, ...field } });
  Object.assign(spec.endpoints.createOrder!, { bodyDatatypeId: 'dt-sample' });
  const document = build(spec, 'orders', true);
  expect(await findErrors(document)).toBeUndefined();
  return { document, sample: document.components.schemas.Sample as never };
}

describe('the document written from the model', () => {
  it('holds the routes, types, enums and rules, and is valid', async () => {
    const orders = build(buildDocumentSpec(), 'orders', true);
    expect(await findErrors(orders)).toBeUndefined();
    expect(listRoutes(orders)).toEqual(ORDERS_ROUTES);
    expect(readTypes(orders)).toEqual(ORDERS_TYPES);
    const catalog = build(buildDocumentSpec(), 'catalog', false);
    expect(await findErrors(catalog)).toBeUndefined();
    expect(listRoutes(catalog)).toEqual(CATALOG_ROUTES);
    expect(catalog.components.securitySchemes).toBeUndefined();
  });

  it('leaves out an endpoint only the app itself calls, which has no route', () => {
    const spec = buildDocumentSpec();
    const ctx = { specData: spec, sharedApps: { catalog: { parts: [], innerEndpointIds: Object.values(spec.endpoints).filter(({ serviceId }) => serviceId === 'catalog').map(({ id }) => id).slice(0, 1) } } };
    const document = buildDocument(ctx as unknown as PluginContext, 'catalog', { title: 'catalog', description: '' }, false) as unknown as Document;
    expect(listRoutes(document)).toHaveLength(CATALOG_ROUTES.length - 1);
  });

  it('writes every kind of rule as a keyword of JSON Schema', async () => {
    const { sample } = await describeFields({
      site: { constraints: { format: 'url' } },
      at: { constraints: { format: 'time' } },
      code: { constraints: { pattern: '^\\d+$', startsWith: 'a.b', endsWith: '$' } },
      tags: { isArray: true, constraints: { uniqueItems: true, minLength: 2 } },
      day: { dataTypeId: 'dt-date', constraints: { format: 'date' } },
      moment: { dataTypeId: 'dt-date' },
      any: { dataTypeId: 'dt-unknown' },
      ratio: { dataTypeId: 'dt-number', constraints: { exclusiveMinimum: 0, multipleOf: 0.5, minLength: 3 } },
    });
    expect(sample.required).toBeUndefined();
    expect(sample.properties).toEqual({
      site: { type: 'string', format: 'uri' },
      at: { type: 'string', pattern: expect.stringContaining('[0-5]') },
      code: { type: 'string', pattern: '^[0-9]+$', allOf: [{ pattern: '^a\\.b' }, { pattern: '\\$$' }] },
      tags: { type: 'array', items: { type: 'string', minLength: 2 }, uniqueItems: true },
      day: { type: 'string', format: 'date' },
      moment: { type: 'string', format: 'date-time' },
      any: {},
      ratio: { type: 'number', exclusiveMinimum: 0, multipleOf: 0.5 },
    });
  });

  it('knows null, a part of an enum, a type that holds itself and names no component may have', async () => {
    const { document, sample } = await describeFields({
      parent: { dataTypeId: 'dt-sample', isNullable: true, description: 'The one above.' },
      state: { enumId: 'en-state', enumValues: ['closed', 'open'] },
      states: { enumId: 'en-state', isArray: true },
    });
    expect(sample.properties).toEqual({
      parent: { anyOf: [{ $ref: '#/components/schemas/Sample' }, { type: 'null' }], description: 'The one above.' },
      state: { type: 'string', enum: ['open', 'closed'] },
      states: { type: 'array', items: { $ref: '#/components/schemas/OrderState' } },
    });
    const spec = buildDocumentSpec();
    spec.dataTypes['dt-order']!.name = 'Größe';
    spec.enums!['en-state']!.name = 'NewOrder';
    const renamed = build(spec, 'orders', true);
    expect(await findErrors(renamed)).toBeUndefined();
    expect(Object.keys(renamed.components.schemas).every((name) => /^[A-Za-z0-9._-]+$/.test(name))).toBe(true);
    expect(Object.keys(renamed.components.schemas)).toHaveLength(Object.keys(document.components.schemas).length + 2);
    expect(readTypes(renamed)).toEqual(ORDERS_TYPES);
  });

  it('describes headers, forms, typed path parameters, answers without a body and two routes on one path', async () => {
    const spec = buildDocumentSpec();
    Object.assign(spec.dataTypes, { 'dt-path': { id: 'dt-path', name: 'OrderPath' } });
    Object.assign(spec.fields, { 'p-id': { id: 'p-id', name: 'number', parentDataTypeId: 'dt-path', dataTypeId: 'dt-integer', isRequired: true, constraints: { minimum: 1 } } });
    Object.assign(spec.endpoints.deleteOrder!, { path: '/orders/:number', pathParamDatatypeId: 'dt-path', headerDatatypeId: 'dt-filter' });
    Object.assign(spec.endpoints.markPaid!, { path: '/orders/:id', formDatatypeId: 'dt-line', name: 'deleteOrder' });
    Object.assign(spec.endpointResponseDataTypeAssociations, { none: { id: 'none', endpointId: 'deleteOrder', httpStatusCode: 204 }, missing: { id: 'missing', endpointId: 'markPaid', httpStatusCode: 404, dataTypeId: 'dt-order' } });
    const document = build(spec, 'orders', true);
    expect(await findErrors(document)).toBeUndefined();
    const { delete: remove, put } = document.paths['/orders/{id}']!;
    expect(document.paths['/orders/{number}']).toBeUndefined();
    expect(remove!.parameters!.map(({ name, in: place, schema }) => [name, place, schema.minimum])).toEqual([['id', 'path', 1], ['page_size', 'header', 1], ['state', 'header', undefined]]);
    expect(put!.parameters!.map(({ name }) => name)).toEqual(['id']);
    expect(Object.keys(put!.requestBody!.content)).toEqual(['application/x-www-form-urlencoded']);
    expect([remove!.operationId, put!.operationId]).toEqual(['deleteOrder2', 'deleteOrder']);
    expect(Object.entries(remove!.responses)).toEqual([['204', { description: 'No Content' }]] as never);
    expect(Object.keys(put!.responses)).toEqual(['200', '404']);
  });
});
