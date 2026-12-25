import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import zodManifestJson from '../../zod/plugin.json';
import zodModule from '../../zod/src/apply';
import { listResources } from '../src/resources/resources';

type Spec = StackInput['specData'];

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const APP = 'services/billing-api';

// An endpoint: method, path, name and the ids of the body, the query and the answer.
type Row = { method: string; path: string; name: string; bodyDatatypeId?: string; queryParamDatatypeId?: string; answer?: [number, string?, boolean?] };

function buildSpec(rows: Row[]): Spec {
  const [sample] = Object.values(MINI_SPEC.endpoints);
  return {
    ...MINI_SPEC,
    endpoints: Object.fromEntries(rows.map((row, index) => [`r-${index}`, { ...row, answer: undefined, id: `r-${index}`, serviceId: 'svc-api', createdAt: sample!.createdAt, updatedAt: sample!.updatedAt }])),
    endpointResponseDataTypeAssociations: Object.fromEntries(
      rows.flatMap(({ answer }, index) => (answer ? [[`a-${index}`, { id: `a-${index}`, endpointId: `r-${index}`, httpStatusCode: answer[0], ...(answer[1] ? { dataTypeId: answer[1] } : {}), isArray: answer[2] ?? false }]] : [])),
    ),
  } as unknown as Spec;
}

const stack = (specData: Spec, options: Record<string, unknown> = { resources: true }, extra: StackInput['plugins'] = []): StackInput => ({
  plugins: [{ manifest: load(manifestJson), module, config: { options: options as never } }, ...extra],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

const SHOP = buildSpec([
  { method: 'POST', path: '/invoices', name: 'create-invoice', bodyDatatypeId: 'dt-invoice', answer: [201, 'dt-invoice'] },
  { method: 'GET', path: '/invoices/:id', name: 'get-invoice', answer: [200, 'dt-invoice'] },
  { method: 'GET', path: '/invoices/search', name: 'search-invoices', answer: [200, 'dt-invoice', true] },
  { method: 'DELETE', path: '/customers/:id', name: 'delete-customer', answer: [204] },
]);

async function render(input: StackInput): Promise<MemoryStore> {
  const store = new MemoryStore();
  expect((await runStack(store, input)).errors).toEqual([]);
  return store;
}

const foldersOf = (paths: string[]): string[] => listResources(buildSpec(paths.map((path, index) => ({ method: 'GET', path, name: `e-${index}` }))), 'svc-api').map((resource) => resource.folder);

describe('genara/nestjs with a folder per resource', () => {
  it('writes a controller that calls a typed method of its service, and registers both', async () => {
    const store = await render(stack(SHOP));
    expect(store.read(`${APP}/src/invoices/invoices.controller.ts`)).toBe(`import { Body, Controller, Get, Param, Post } from '@nestjs/common';

import { Invoice } from '../dto/invoice.dto';
import { InvoicesService } from './invoices.service';

@Controller()
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Post('/invoices')
  createInvoice(@Body() body: Invoice): Promise<Invoice> {
    return this.invoices.createInvoice(body);
  }

  @Get('/invoices/search')
  searchInvoices(): Promise<Invoice[]> {
    return this.invoices.searchInvoices();
  }

  @Get('/invoices/:id')
  getInvoice(@Param('id') id: string): Promise<Invoice> {
    return this.invoices.getInvoice(id);
  }
}
`);
    // No import but the one of the class: a method added later must not need one that is gone.
    expect(store.read(`${APP}/src/customers/customers.service.ts`)).toBe(`import { Injectable } from '@nestjs/common';

@Injectable()
export class CustomersService {
  async deleteCustomer(id: string): Promise<void> {
    throw new Error('DELETE /customers/:id is not implemented');
  }
}
`);
    expect(store.read(`${APP}/src/customers/customers.controller.ts`)).toContain("  @Delete('/customers/:id')\n  @HttpCode(204)\n");
    const appModule = store.read(`${APP}/src/app.module.ts`)!;
    expect(appModule).toContain('controllers: [CustomersController, InvoicesController]');
    expect(appModule).toContain('providers: [CustomersService, InvoicesService]');
    expect(appModule).toContain('imports: [HealthModule]');
    await assertDeterministic(stack(SHOP));
  });

  it('leaves out the single controller, the guard and the decorator, and says so in the README and the rules', async () => {
    const store = await render(stack(SHOP));
    for (const path of ['billing-api.controller.ts', 'billing-api.service.ts', 'billing-api.guard.ts', 'decorators/cookies-dto.decorator.ts']) expect(store.read(`${APP}/src/${path}`)).toBeNull();
    const readme = store.read(`${APP}/README.md`)!;
    // Below the file, a line per endpoint with the method the logic goes into.
    expect(readme).toMatch(/`src\/invoices\/invoices\.service\.ts`\n\n- `POST [^`]+`: `createInvoice\([^\n]+\n- [^\n]+`searchInvoices\([^\n]+\n- `GET [^`]+`: `getInvoice\(id: string\)` answers 200 with `Invoice`/);
    expect(readme).not.toContain('billing-api.service.ts');
    const rules = store.read(`${APP}/CLAUDE.md`)!;
    expect(rules).not.toContain('<entity>.module.ts');
    expect(rules).toContain('- **One module:**');
  });

  it('keeps one controller and one service without the option, for a project from before it, and for a service that turns it off', async () => {
    const before = await render(stack(SHOP, {}));
    expect(before.read(`${APP}/src/billing-api.controller.ts`)).toContain('Your code comes here');
    expect(before.read(`${APP}/src/billing-api.guard.ts`)).not.toBeNull();
    expect(before.list().filter((path) => path.includes('/invoices/'))).toEqual([]);
    expect((await render(stack(SHOP, { resources: false }))).snapshot()).toEqual(before.snapshot());
    const own = { ...SHOP, plugins: [{ id: 'genara/nestjs', version: '0.13.0', enabled: true, configuration: {}, serviceIds: [], serviceConfiguration: { 'svc-api': { options: { resources: false } } } }] } as unknown as Spec;
    expect((await render(stack(own))).read(`${APP}/src/billing-api.service.ts`)).not.toBeNull();
  });

  it('takes the folder from the first part of the path that names something', () => {
    expect(foldersOf(['/api/v1/orders', '/:tenant/orders/:id', '/ticketTypes', '/ticket-types/:id'])).toEqual(['orders', 'ticket-types']);
    // The folder of the service itself holds the rest and comes last: /:slug would take the routes of the others.
    expect(foldersOf(['/:slug', '/', '/zones'])).toEqual(['zones', 'billing-api']);
    expect(foldersOf(['/health/info', '/dto', '/prisma'])).toEqual(['dto-resource', 'health-resource', 'prisma-resource']);
    expect(foldersOf([])).toEqual(['billing-api']);
  });

  it('turns every name into one the compiler takes', async () => {
    const spec = buildSpec([
      { method: 'POST', path: '/2fa', name: '2fa' },
      { method: 'POST', path: '/new', name: 'delete' },
      { method: 'PUT', path: '/new/:body', name: 'put', bodyDatatypeId: 'dt-invoice' },
    ]);
    const store = await render(stack(spec));
    expect(store.read(`${APP}/src/2fa/2fa.controller.ts`)).toContain('constructor(private readonly resource2fa: Resource2faService) {}');
    const controller = store.read(`${APP}/src/new/new.controller.ts`)!;
    expect(controller).toContain('constructor(private readonly new_: NewService) {}');
    // Both a :body in the path and a request body.
    expect(controller).toContain('return this.new_.put(body2, body);');
    expect(store.read(`${APP}/src/new/new.service.ts`)).toContain('async put(body2: string, body: Invoice): Promise<unknown> {');
  });

  it('writes a service without a controller for a service that has no endpoints', async () => {
    const store = await render(stack(buildSpec([])));
    expect(store.read(`${APP}/src/billing-api/billing-api.controller.ts`)).toBeNull();
    expect(store.read(`${APP}/src/app.module.ts`)).toContain('controllers: [],\n  providers: [BillingApiService]');
  });

  it('hands a schema to a pipe at the parameter and imports the type of an answer as a type', async () => {
    const typed = structuredClone(SHOP) as Spec;
    (typed.dataTypes['dt-invoice'] as { declarationStyle?: string }).declarationStyle = 'zod';
    const controller = (await render(stack(typed, { resources: true }, [{ manifest: load(zodManifestJson), module: zodModule }]))).read(`${APP}/src/invoices/invoices.controller.ts`)!;
    expect(controller).toContain("import { SchemaValidationPipe } from '../pipes/schema-validation.pipe';");
    expect(controller).toContain("import type { Invoice } from '../dto/invoice.dto';");
    expect(controller).toMatch(/createInvoice\(\s*@Body\(new SchemaValidationPipe\(\w+\)\) body: Invoice/);
  });

  it('is on for a new installation only', () => {
    expect(manifestJson.contributes.options.find((option) => option.key === 'resources')).toMatchObject({ default: false, initial: true });
  });
});
