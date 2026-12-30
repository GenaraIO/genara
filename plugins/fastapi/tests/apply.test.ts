import { describe, expect, it } from 'bun:test';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { RICH_SPEC, stack } from './fixtures';

const render = async (...input: Parameters<typeof stack>): Promise<MemoryStore> => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(...input));
  expect(result.errors).toEqual([]);
  return store;
};

describe('genara/fastapi on MINI_SPEC', () => {
  it('writes the service files', async () => {
    const store = await render();
    expect(store.list().filter((path) => path.startsWith('services/billing-api/')).sort()).toEqual([
      'services/billing-api/.env-example',
      'services/billing-api/.gitignore',
      'services/billing-api/README.md',
      'services/billing-api/app/__init__.py',
      'services/billing-api/app/known_fields.py',
      'services/billing-api/app/main.py',
      'services/billing-api/app/routes.py',
      'services/billing-api/app/schemas.py',
      'services/billing-api/requirements.txt',
    ]);
  });

  it('merges its requirement next to pydantic', async () => {
    const store = await render();
    expect(store.read('services/billing-api/requirements.txt')).toBe(
      'fastapi[standard]>=0.115,<1\nopentelemetry-api<1.46\npydantic>=2.12,<3\n',
    );
  });

  it('renders one empty handler per endpoint, path parameters in FastAPI spelling', async () => {
    const routes = (await render()).read('services/billing-api/app/routes.py')!;
    expect(routes).toBe(`from typing import Annotated

from fastapi import APIRouter, Depends

from app.known_fields import KnownFields
from app.schemas import Customer, Invoice

router = APIRouter()


@router.get("/invoices", operation_id="listInvoices")
async def list_invoices() -> None:
    """Serves GET /invoices."""


@router.post("/invoices", operation_id="createInvoice")
async def create_invoice(body: Annotated[Invoice, KnownFields()]) -> None:
    """Serves POST /invoices."""


@router.get("/customers/{id}", operation_id="getCustomer")
async def get_customer(id: str, path: Annotated[Customer, Depends()]) -> None:
    """Serves GET /customers/{id}."""
`);
  });

  // Customer is the path model; `id` is no field of it, so the route takes `id` on its own too.
  it('renders the referenced types as Pydantic models', async () => {
    const schemas = (await render()).read('services/billing-api/app/schemas.py')!;
    expect(schemas).toBe(`from pydantic import BaseModel


class Invoice(BaseModel):
    invoiceNumber: str
    amount: float
    tags: list[str] | None = None


class Customer(BaseModel):
    displayName: str
    active: bool
`);
  });

  it('renders field constraints through the Pydantic style, imports included', async () => {
    const specData = structuredClone(MINI_SPEC);
    (specData.fields['f-4'] as { constraints?: object }).constraints = { minLength: 2, maxLength: 40 };
    const schemas = (await render(specData)).read('services/billing-api/app/schemas.py')!;
    expect(schemas).toContain('from typing import Annotated\n\nfrom pydantic import BaseModel, Field');
    expect(schemas).toContain('    displayName: Annotated[str, Field(min_length=2, max_length=40)]');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});

describe('genara/fastapi on every slot', () => {
  it('writes query, header and form as parameter models, with the response', async () => {
    const routes = (await render(RICH_SPEC)).read('services/billing-api/app/routes.py')!;
    expect(routes).toContain('from typing import Annotated\n\nfrom fastapi import APIRouter, Depends, Form, Header, Query\n');
    expect(routes).toContain('from app.schemas import Customer, CustomerKey, Invoice, PageQuery, TraceHeaders, UploadForm');
    expect(routes).toContain(
      '@router.post("/invoices", operation_id="createInvoice", status_code=201, responses={404: {"model": Customer}})\nasync def create_invoice(body: Annotated[Invoice, KnownFields()]) -> Invoice:',
    );
    expect(routes).toContain(
      '@router.get("/customers/{id}", operation_id="getCustomer", responses={202: {"model": list[Invoice]}})\nasync def get_customer(id: str, path: Annotated[Customer, Depends()]) -> Customer:',
    );
    expect(routes).toContain('async def list_invoices() -> list[Invoice]:');
    expect(routes).toContain(
      'async def search_invoices(\n    query: Annotated[PageQuery, Query(), KnownFields()], headers: Annotated[TraceHeaders, Header()]\n) -> None:\n    """Pages through \\"invoices\\"."""\n',
    );
    expect(routes).toContain(
      '@router.put("/invoices/{customer_id}/upload", operation_id="uploadInvoice")\nasync def upload_invoice(\n    path: Annotated[CustomerKey, Depends()], form: Annotated[UploadForm, Form(), KnownFields()]\n) -> None:',
    );
  });

  it('renders each type in its own Python style, a foreign style as Pydantic', async () => {
    const schemas = (await render(RICH_SPEC)).read('services/billing-api/app/schemas.py')!;
    expect(schemas.split('\n\n\n')[0]).toBe('from datetime import datetime\nfrom typing import Annotated\n\nfrom pydantic import BaseModel, ConfigDict, Field');
    expect(schemas).toContain('class PageQuery(BaseModel):\n    page: int | None = None\n    since: datetime | None = None');
    expect(schemas).toContain('class TraceHeaders(BaseModel):\n    traceId: str');
    // UploadForm asks for a dataclass, but FastAPI reads a form model only from a BaseModel.
    expect(schemas).toContain('class UploadForm(BaseModel):\n    title: str');
    // A type name with a space becomes a class name, and the field naming it follows.
    expect(schemas).toContain('class InvoiceLine(BaseModel):\n    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)\n    text: str');
    // A field named like a builtin type is renamed and keeps its JSON key as the alias.
    expect(schemas).toContain(
      '    str_: Annotated[str | None, Field(alias="str")] = None\n    list_: Annotated[list[int] | None, Field(alias="list")] = None\n    note: str\n',
    );
    expect(schemas).toContain('    lines: list[InvoiceLine] | None = None');
    expect(schemas.indexOf('class InvoiceLine')).toBeLessThan(schemas.indexOf('class Invoice('));
  });

  it('keeps a dataclass where FastAPI accepts one: the body', async () => {
    const rich = RICH_SPEC as unknown as { endpoints: Record<string, object> };
    const spec = {
      ...rich,
      endpoints: { ...rich.endpoints, 'e-5': { name: 'uploadInvoice', method: 'PUT', path: '/up', serviceId: 'svc-api', bodyDatatypeId: 'dt-upload' } },
    } as unknown as typeof RICH_SPEC;
    const schemas = (await render(spec)).read('services/billing-api/app/schemas.py')!;
    expect(schemas).toContain('@dataclass\nclass UploadForm:\n    title: str');
  });

  it('defers annotations for a cycle, and renames what Python reserves', async () => {
    const store = await render(RICH_SPEC);
    const schemas = store.read('services/graph-api/app/schemas.py')!;
    expect(schemas.startsWith('from __future__ import annotations\n\nfrom typing import Annotated\n\nfrom pydantic import BaseModel, ConfigDict, Field')).toBe(true);
    // A keyword is renamed and keeps its JSON key as the alias, so a TypeScript client still sends `class`.
    expect(schemas).toContain(
      '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)\n    target: Node\n    class_: Annotated[str | None, Field(alias="class")] = None',
    );

    const routes = store.read('services/graph-api/app/routes.py')!;
    expect(routes).toContain('@router.post("/graph/{body}", operation_id="import")\nasync def import_(body: str, body_2: Annotated[Node, KnownFields()]) -> None:');
    expect(routes).toContain('@router.delete("/graph", operation_id="import")\nasync def import__2() -> str:');
    expect(routes).toContain('@router.head("/", operation_id="2fa")\nasync def route_2fa() -> None:');
  });

  it('listens on HOST and PORT, an empty one counts as none', async () => {
    const main = (await render(RICH_SPEC)).read('services/billing-api/app/main.py')!;
    expect(main).toContain('        host=os.environ.get("HOST") or "0.0.0.0",\n        port=int(os.environ.get("PORT") or "3020"),\n    )\n');
  });

  it('writes the service variables, a secret without its value', async () => {
    const env = (await render(RICH_SPEC)).read('services/billing-api/.env-example');
    expect(env).toBe(`PORT=

HOST=

API_KEY=

# Where the data lives.
# Postgres only.
DATABASE_URL=postgres://db/x

GREETING="hi there"
`);
  });

  it('keeps the README to what the code does not say: the app, its commands and its environment', async () => {
    const readme = (await render(RICH_SPEC)).read('services/billing-api/README.md')!;
    expect(readme.match(/^#+ .*/gm)).toEqual(['# billing-api', '## Run']);
    expect(readme).toContain('cd services/billing-api\npip install -r requirements.txt\n');
    expect(readme).toContain('listens on `PORT`, 3020 without it, and on `HOST`, every address without it');
    expect(readme).not.toContain('searchInvoices');
  });

  it('renders a service whose routes name no type', async () => {
    const mini = RICH_SPEC as unknown as { endpoints: Record<string, { serviceId: string }> };
    const spec = {
      ...mini,
      endpoints: Object.fromEntries(Object.entries(mini.endpoints).filter(([id]) => id === 'e-8')),
    } as unknown as typeof RICH_SPEC;
    const store = await render(spec);
    expect(store.read('services/graph-api/app/schemas.py')).toBe(
      '"""Data types of this service. Its routes name none yet."""\n',
    );
    expect(store.read('services/graph-api/app/routes.py')).toStartWith('from fastapi import APIRouter\n\nrouter');
  });

  it('keeps a SQLModel model in its own style', async () => {
    const spec = {
      ...(RICH_SPEC as unknown as Record<string, Record<string, unknown>>),
      dataTypes: {
        ...(RICH_SPEC as unknown as { dataTypes: Record<string, object> }).dataTypes,
        'dt-invoice': { name: 'Invoice', isPredefined: false, declarationStyle: 'sqlmodel' },
      },
    } as unknown as typeof RICH_SPEC;
    const store = await render(spec, true);
    expect(store.read('services/billing-api/app/schemas.py')).toContain('class Invoice(SQLModel):');
    expect(store.read('services/billing-api/requirements.txt')).toBe(
      'fastapi[standard]>=0.115,<1\nopentelemetry-api<1.46\npydantic-settings>=2.6,<3\npydantic>=2.12,<3\nsqlmodel>=0.0.22,<1\n',
    );
  });

  it('is deterministic on every slot', async () => {
    await assertDeterministic(stack(RICH_SPEC));
  });
});

describe('genara/fastapi in a mixed project', () => {
  const scoped = (fastapi: string[], nest: string[]) =>
    ({
      ...(RICH_SPEC as unknown as Record<string, unknown>),
      plugins: [
        { id: 'genara/fastapi', version: '1.0.0', configuration: {}, ...(fastapi.length > 0 ? { appliesTo: fastapi.map((id) => ({ type: 'service', id })) } : {}) },
        { id: 'genara/nestjs', version: '1.0.0', configuration: {}, ...(nest.length > 0 ? { appliesTo: nest.map((id) => ({ type: 'service', id })) } : {}) },
      ],
    }) as unknown as typeof RICH_SPEC;

  it('renders only its own services, and pydantic stays out of the others', async () => {
    const input = stack(scoped(['svc-api'], ['svc-graph']), true);
    const store = new MemoryStore();
    const result = await runStack(store, { ...input, serviceScope: { 'genara/fastapi': ['svc-api'] } } as never);
    expect(result.errors).toEqual([]);
    expect(store.read('services/billing-api/requirements.txt')).toContain('pydantic');
    expect(store.read('services/graph-api/requirements.txt')).toBeNull();
  });

  it('refuses a service that nestjs renders as well', async () => {
    const parsed = parseManifestV2({
      manifestVersion: 2,
      id: 'genara/nestjs',
      version: '1.18.0',
      displayName: 'Nest',
      description: 'test double',
      vendor: 'Genara',
      engines: { genara: '^2.1.0' },
      main: 'src/apply.ts',
      appliesTo: ['service'],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const nestDouble: LoadedPlugin = { manifest: parsed.manifest, module: { apply: async () => {} } };
    const input = stack(scoped([], []), true);
    const store = new MemoryStore();
    const result = await runStack(store, { ...input, plugins: [...input.plugins, nestDouble] });
    expect(result.errors.join('\n')).toContain('is rendered by genara/nestjs too');
  });
});
