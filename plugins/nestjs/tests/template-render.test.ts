import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { parseManifestV2, definePlugin } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import { asNestjs } from './_as-nestjs';
import module from '../src/apply';
import zodManifestJson from '../../zod/plugin.json';

// Recorded from the render before the template parts moved into this plugin: the output must not change.
const load = (raw: unknown) => {
  const parsed = parseManifestV2(asNestjs(raw));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const at = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const base = MINI_SPEC as never as Record<string, Record<string, unknown>> & { dataTypes: Record<string, unknown> };

// Nested type, array of a nested type, date, query/path parameters and responses on top of the mini spec.
const richSpec = (chosen: Record<string, unknown> = {}) =>
  ({
    ...MINI_SPEC,
    dataTypes: {
      ...base.dataTypes,
      'dt-invoice': { ...(base.dataTypes['dt-invoice'] as object), ...chosen },
      'dt-order': { ...stamps, id: 'dt-order', name: 'Order Line', isPredefined: false, description: 'One line' },
      'dt-date': { ...stamps, id: 'dt-date', name: 'DATE', isPredefined: true },
    },
    fields: {
      ...base.fields,
      'f-6': { ...stamps, id: 'f-6', name: 'customer', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-customer', isRequired: true },
      'f-7': { ...stamps, id: 'f-7', name: 'lines', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-order', isRequired: false, isArray: true },
      'f-8': { ...stamps, id: 'f-8', name: 'sku', parentDataTypeId: 'dt-order', dataTypeId: 'dt-string', isRequired: true },
      'f-9': { ...stamps, id: 'f-9', name: 'issuedOn', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-date', isRequired: false },
    },
    endpoints: {
      ...base.endpoints,
      'e-4': { ...stamps, id: 'e-4', name: 'searchInvoices', method: 'GET', path: '/invoices/search', serviceId: 'svc-api', queryParamDatatypeId: 'dt-order' },
      'e-5': { ...stamps, id: 'e-5', name: 'updateInvoice', method: 'PUT', path: '/invoices/:id', serviceId: 'svc-api', bodyDatatypeId: 'dt-invoice', pathParamDatatypeId: 'dt-order' },
      'e-6': { ...stamps, id: 'e-6', name: 'deleteInvoice', method: 'DELETE', path: '/invoices/:id', serviceId: 'svc-api' },
    },
    endpointResponseDataTypeAssociations: {
      'r-1': { ...stamps, id: 'r-1', endpointId: 'e-1', dataTypeId: 'dt-invoice', httpStatusCode: 200, isArray: true },
      'r-2': { ...stamps, id: 'r-2', endpointId: 'e-3', dataTypeId: 'dt-customer', httpStatusCode: 200 },
    },
  }) as never;

const render = async (chosen: Record<string, unknown> = {}, withZod = false) => {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      ...(withZod ? [{ manifest: load(zodManifestJson), module: definePlugin({ async apply() {} }) }] : []),
      { manifest: load(manifestJson), module },
    ],
    services: [{ id: 'svc-api' }],
    spec: stubSpec(),
    specData: richSpec(chosen),
  });
  expect(result.errors).toEqual([]);
  return (path: string) => store.read(`services/billing-api/${path}`);
};

describe('the template parts inside genara/nestjs', () => {
  it('renders nested types with a check of what is inside, arrays and dates into the DTOs', async () => {
    const read = await render();
    expect(read('src/dto/invoice.dto.ts')).toBe("import { IsString, IsNumber, IsArray, ValidateIf, IsObject, ValidateNested, IsDate } from 'class-validator';\nimport { Customer } from './customer.dto';\nimport { Type } from 'class-transformer';\nimport { OrderLine } from './order-line.dto';\n\n\nexport class Invoice {\n  @IsString()\n  invoiceNumber: string;\n  @IsNumber()\n  amount: number;\n  @IsString({ each: true })\n  @IsArray()\n  @ValidateIf((_object, value) => value !== undefined)\n  tags?: string[];\n  @Type(() => Customer)\n  @IsObject()\n  @ValidateNested()\n  customer: Customer;\n  @Type(() => OrderLine)\n  @IsArray()\n  @ValidateIf((_object, value) => value !== undefined)\n  @IsObject({ each: true })\n  @ValidateNested({ each: true })\n  lines?: OrderLine[];\n  @Type(() => Date)\n  @IsDate()\n  @ValidateIf((_object, value) => value !== undefined)\n  issuedOn?: Date;\n}");
    expect(read('src/dto/order-line.dto.ts')).toBe("import { IsString } from 'class-validator';\n\n\nexport class OrderLine {\n  @IsString()\n  sku: string;\n}");
  });

  it('names the schema of a nested type, and stays loadable when a type contains itself (benchmark)', async () => {
    const zod = { declarationStyle: 'zod', declarationStylePlugin: 'genara/zod' };
    const spec = richSpec(zod) as { dataTypes: Record<string, object>; fields: Record<string, object> };
    spec.dataTypes['dt-order'] = { ...spec.dataTypes['dt-order'], ...zod };
    spec.fields['f-self'] = { ...stamps, id: 'f-self', name: 'parts', parentDataTypeId: 'dt-order', dataTypeId: 'dt-order', isRequired: false, isArray: true };
    const store = new MemoryStore();
    const plugins = [{ manifest: load(zodManifestJson), module: definePlugin({ async apply() {} }) }, { manifest: load(manifestJson), module }];
    expect((await runStack(store, { plugins, services: [{ id: 'svc-api' }], spec: stubSpec(), specData: spec as never })).errors).toEqual([]);
    const read = (name: string) => store.read(`services/billing-api/src/dto/${name}.dto.ts`)!;
    expect(read('invoice')).toContain("import { orderLineSchema } from './order-line.dto';");
    expect(read('invoice')).toContain('lines: z.array(orderLineSchema).optional(),');
    // Customer is a class: it has no schema to name.
    expect(read('invoice')).toContain("import type { Customer } from './customer.dto';");
    expect(read('invoice')).toContain("customer: z.custom<Customer>((value) => typeof value === 'object' && value !== null),");
    expect(read('order-line')).toContain('parts: z.array(z.lazy((): z.ZodType<unknown> => orderLineSchema)).optional(),');
  });

  it('renders the controller as recorded', async () => {
    const read = await render();
    expect(createHash('sha256').update(read('src/billing-api.controller.ts')!).digest('hex')).toBe('858b95c928f535ac01aab12a6756ce164a2e44fffefb59e574f2f02b7b28e95a');
  });

  it('gives a handler each :name of its path when no data type describes them (benchmark)', async () => {
    const controller = (await render())('src/billing-api.controller.ts')!;
    expect(controller).toContain('@Delete("/invoices/:id")\ndeleteInvoice(@Param("id") id: string){');
    expect(controller).toContain('updateInvoice(@Param() params: OrderLine,@Body() body: Invoice){');
  });

  it('writes the first success status when Nest would answer with another one, also without a body (benchmark)', async () => {
    const spec = richSpec() as { endpointResponseDataTypeAssociations: Record<string, unknown>; endpoints: Record<string, { method: string }> };
    const store = new MemoryStore();
    spec.endpointResponseDataTypeAssociations = {
      ...spec.endpointResponseDataTypeAssociations,
      'r-gone': { ...stamps, id: 'r-gone', endpointId: 'e-6', httpStatusCode: 204 },
      'r-post': { ...stamps, id: 'r-post', endpointId: 'e-4', dataTypeId: 'dt-invoice', httpStatusCode: 201 },
    };
    spec.endpoints['e-4'] = { ...spec.endpoints['e-4']!, method: 'POST' };
    await runStack(store, { plugins: [{ manifest: load(manifestJson), module }], services: [{ id: 'svc-api' }], spec: stubSpec(), specData: spec as never });
    const controller = store.read('services/billing-api/src/billing-api.controller.ts')!;
    expect(controller).toContain('@Delete("/invoices/:id")\n@HttpCode(204)');
    expect(controller).toContain('@Post("/invoices/search")\nsearchInvoices(');
  });

  it('renders a plugin declaration style, with only a check for an object where a nested type has no schema', async () => {
    const read = await render({ declarationStyle: 'zod', declarationStylePlugin: 'genara/zod' }, true);
    expect(read('src/dto/invoice.dto.ts')).toBe("import { z } from 'zod';\nimport type { Customer } from './customer.dto';\nimport type { OrderLine } from './order-line.dto';\n\n\nexport const invoiceSchema = z.object({\n  invoiceNumber: z.string(),\n  amount: z.number(),\n  tags: z.array(z.string()).optional(),\n  customer: z.custom<Customer>((value) => typeof value === 'object' && value !== null),\n  lines: z.array(z.custom<OrderLine>((value) => typeof value === 'object' && value !== null)).optional(),\n  issuedOn: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),\n});\n\nexport type Invoice = z.infer<typeof invoiceSchema>;");
  });
});
