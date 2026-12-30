import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RouteAccess } from '../src/route-access';
import { buildRoutePath, planRoutes, renderRoutes as renderPlans } from '../src/routes';
import { collectServiceTypes } from '../src/schemas';
import type { Spec, SpecEndpoint } from '../src/spec';
import { findPython, runRuff } from './python';

const endpoint = (name: string, path: string, over: Partial<SpecEndpoint> = {}): SpecEndpoint => ({
  name,
  method: 'POST',
  path,
  serviceId: 'svc',
  ...over,
});

const buildSpec = (endpoints: Record<string, SpecEndpoint>, responses: Spec['endpointResponseDataTypeAssociations'] = {}): Spec => ({
  services: { svc: { name: 'svc' } },
  dataTypes: {
    'dt-string': { name: 'STRING', isPredefined: true },
    'dt-date': { name: 'DATE', isPredefined: true },
    'dt-invoice': { name: 'Invoice' },
    'dt-draft': { name: 'Draft' },
    'dt-upload': { name: 'UploadForm' },
    'dt-create': { name: 'create' },
    'dt-list': { name: 'list' },
  },
  fields: { 'f-1': { name: 'title', parentDataTypeId: 'dt-upload', dataTypeId: 'dt-string', isRequired: true } },
  enums: {},
  endpoints,
  endpointResponseDataTypeAssociations: responses,
  variables: {},
  variableServiceAssociations: {},
});

// A stand-in for fastapi: each route decorator resolves the handler's annotations, as FastAPI does.
const FASTAPI_STUB = `import typing


def Depends(*args, **kwargs):
    return None


Query = Header = Form = Depends


class APIRouter:
    def __init__(self):
        self.routes = []

    def _route(self, path, **options):
        def register(handler):
            typing.get_type_hints(handler, include_extras=True)
            self.routes.append((path, handler.__name__))
            return handler

        return register

    get = post = put = patch = delete = options = head = _route
`;

const renderRoutes = (spec: Spec, serviceId: string, access?: ReadonlyMap<string, RouteAccess>): string => renderPlans(planRoutes(spec, serviceId), access);

const root = mkdtempSync(join(tmpdir(), 'fastapi-routes-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let runs = 0;

/** Imports `routes` next to a fastapi stand-in and stub schema classes; prints each registered route. */
function importRoutes(routes: string, classes: string[]): { code: number; out: string; err: string; path: string } {
  const dir = join(root, `run${(runs += 1)}`);
  mkdirSync(join(dir, 'app'), { recursive: true });
  mkdirSync(join(dir, 'fastapi'));
  writeFileSync(join(dir, 'fastapi/__init__.py'), FASTAPI_STUB);
  writeFileSync(join(dir, 'app/__init__.py'), '');
  writeFileSync(join(dir, 'app/known_fields.py'), 'class KnownFields:\n    pass\n');
  writeFileSync(join(dir, 'app/schemas.py'), classes.map((name) => `class ${name}:\n    pass\n`).join('\n\n'));
  writeFileSync(join(dir, 'app/routes.py'), routes);
  const python = findPython([], ['typing']);
  const result = Bun.spawnSync([...python, '-c', 'from app.routes import router\nfor route in router.routes: print(*route)'], { cwd: dir });
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString(), path: join(dir, 'app/routes.py') };
}

describe('renderRoutes', () => {
  it('leaves a handler empty but for a docstring, which is a whole body in Python', () => {
    const routes = renderRoutes(buildSpec({ a: endpoint('status', '/status'), b: endpoint('check', '/check/:status') }), 'svc');
    expect(routes).toStartWith('from fastapi import APIRouter\n\nrouter = APIRouter()\n');
    expect(routes).toContain('async def status() -> None:\n    """Serves POST /status."""\n');
    expect(routes).toEndWith('async def check(status: str) -> None:\n    """Serves POST /check/{status}."""\n');
    expect(importRoutes(routes, [])).toMatchObject({ code: 0, out: '/status status\n/check/{status} check' });
  });

  it('keeps the module name router for the router', () => {
    const routes = renderRoutes(buildSpec({ a: endpoint('router', '/r') }), 'svc');
    expect(routes).toContain('router = APIRouter()');
    expect(routes).toContain('async def router_2() -> None:');
  });

  it('drops the body when a form is set', () => {
    const spec = buildSpec({ a: endpoint('upload', '/upload', { formDatatypeId: 'dt-upload', bodyDatatypeId: 'dt-draft' }) });
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain('async def upload(form: Annotated[UploadForm, Form(), KnownFields()]) -> None:');
    expect(routes).not.toContain('Draft');
    expect(collectServiceTypes(spec, 'svc')).toEqual(['dt-upload']);
  });

  it('returns the Python type of a predefined success and lists every other response', () => {
    const spec = buildSpec({ a: endpoint('create', '/invoices') }, {
      r1: { endpointId: 'a', dataTypeId: 'dt-invoice', httpStatusCode: 201 },
      r2: { endpointId: 'a', dataTypeId: 'dt-string', httpStatusCode: 200 },
      r3: { endpointId: 'a', dataTypeId: 'dt-string', httpStatusCode: 400 },
    });
    expect(renderRoutes(spec, 'svc')).toContain(
      '@router.post("/invoices", operation_id="create", responses={201: {"model": Invoice}, 400: {"model": str}})\nasync def create() -> str:',
    );
  });

  it('returns a list of a predefined type, and imports what the type needs', () => {
    const list = buildSpec({ a: endpoint('names', '/names', { method: 'GET' }) }, { r1: { endpointId: 'a', dataTypeId: 'dt-string', httpStatusCode: 200, isArray: true } });
    expect(renderRoutes(list, 'svc')).toContain('async def names() -> list[str]:');
    const dated = buildSpec({ a: endpoint('since', '/since', { method: 'GET' }) }, { r1: { endpointId: 'a', dataTypeId: 'dt-date', httpStatusCode: 200 } });
    const routes = renderRoutes(dated, 'svc');
    expect(routes).toContain('from datetime import datetime');
    expect(routes).toContain('async def since() -> datetime:');
  });

  it('keeps the status of a predefined success other than 200', () => {
    const spec = buildSpec({ a: endpoint('accept', '/jobs') }, { r1: { endpointId: 'a', dataTypeId: 'dt-string', httpStatusCode: 202 } });
    expect(renderRoutes(spec, 'svc')).toContain('@router.post("/jobs", operation_id="accept", status_code=202)\nasync def accept() -> str:');
  });

  it('escapes a handler named after a builtin, so a later annotation still means the builtin', () => {
    const spec = buildSpec(
      {
        a: endpoint('list', '/invoices', { method: 'GET' }),
        b: endpoint('id', '/invoices/:id', { method: 'GET' }),
        c: endpoint('filter', '/filter', { method: 'GET' }),
      },
      {
        r1: { endpointId: 'a', dataTypeId: 'dt-invoice', httpStatusCode: 200, isArray: true },
        r2: { endpointId: 'c', dataTypeId: 'dt-invoice', httpStatusCode: 200, isArray: true },
      },
    );
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain('async def list_() -> list[Invoice]:');
    expect(routes).toContain('@router.get("/invoices/{id}", operation_id="id")\nasync def id_(id: str) -> None:');
    expect(routes).toContain('async def filter_() -> list[Invoice]:');
    expect(importRoutes(routes, ['Invoice'])).toMatchObject({ code: 0, out: '/invoices list_\n/invoices/{id} id_\n/filter filter_' });
  });

  it('aliases a schema import that a handler name or a builtin would take', () => {
    const spec = buildSpec({ a: endpoint('create', '/c', { bodyDatatypeId: 'dt-create' }), b: endpoint('items', '/i', { bodyDatatypeId: 'dt-list' }) });
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain('from app.schemas import create as create_2\nfrom app.schemas import list_\n');
    expect(routes).toContain('async def create(body: Annotated[create_2, KnownFields()]) -> None:');
    expect(routes).toContain('async def items(body: Annotated[list_, KnownFields()]) -> None:');
    expect(importRoutes(routes, ['create', 'list_'])).toMatchObject({ code: 0 });
  });

  it('routes every spec method and refuses any other', () => {
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];
    const spec = buildSpec(Object.fromEntries(methods.map((method) => [method, endpoint(`do ${method}`, `/${method}`, { method })])));
    const routes = renderRoutes(spec, 'svc');
    for (const method of methods) expect(routes).toContain(`@router.${method.toLowerCase()}("/${method}", operation_id="do ${method}")`);
    for (const method of ['TRACE', 'get', 'CONNECT', 'constructor', '__proto__']) {
      expect(() => renderRoutes(buildSpec({ a: endpoint('x', '/x', { method }) }), 'svc')).toThrow(
        `endpoint "x" has the method "${method}"; FastAPI routes GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD`,
      );
    }
  });

  it('writes a description as a docstring ruff keeps, whatever quotes or control characters it holds', () => {
    const spec = buildSpec({
      a: endpoint('quoted', '/q', { description: 'Ends with a "quote"' }),
      b: endpoint('control', '/c', { description: 'Has a NUL \0 and a backslash \\' }),
      c: endpoint('lines', '/l', { description: 'First line.\n\n  Indented "detail".\nLast """ line' }),
    });
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain('async def quoted() -> None:\n    """Ends with a \\"quote\\""""\n');
    expect(routes).toContain('async def control() -> None:\n    """Has a NUL \\x00 and a backslash \\\\"""\n');
    expect(routes).toContain('async def lines() -> None:\n    """First line.\n\n      Indented \\"detail\\".\n    Last \\"\\"\\" line\n    """\n');
    const run = importRoutes(routes, []);
    expect(run.code).toBe(0);
    expect(runRuff(run.path)).toBe('clean');
  });
});

describe('string literals in routes.py', () => {
  it('writes a route and operation id with quotes as ruff format keeps them', () => {
    const spec = buildSpec({ a: endpoint('say "hi"', '/a"b/:id', { method: 'GET' }), b: endpoint("it's", "/it's", { method: 'GET' }) });
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain(`@router.get('/a"b/{id}', operation_id='say "hi"')\nasync def say_hi(id: str) -> None:`);
    expect(routes).toContain(`@router.get("/it's", operation_id="it's")\nasync def it_s() -> None:`);
    const run = importRoutes(routes, []);
    expect(run).toMatchObject({ code: 0, out: '/a"b/{id} say_hi\n/it\'s it_s' });
    expect(runRuff(run.path)).toBe('clean');
  });
});

describe('buildRoutePath', () => {
  it('turns path parameters into distinct Python parameters, a builtin name kept', () => {
    expect(buildRoutePath([{ text: 'a' }, { param: 'a-b' }, { param: 'a_b' }])).toEqual({ route: '/a/{a_b}/{a_b_2}', names: ['a_b', 'a_b_2'] });
    expect(buildRoutePath([{ text: 'a' }, { param: 'x' }, { param: 'x' }])).toEqual({ route: '/a/{x}/{x_2}', names: ['x', 'x_2'] });
    expect(buildRoutePath([{ param: 'id' }, { param: 'class' }, { param: '2fa' }])).toEqual({ route: '/{id}/{class_}/{param_2fa}', names: ['id', 'class_', 'param_2fa'] });
  });

  it('renders handlers with clashing path parameters that Python imports and ruff accepts', () => {
    const spec = buildSpec({ a: endpoint('pair', '/a/:a-b/:a_b', { method: 'GET' }), b: endpoint('twice', '/b/:x/:x', { method: 'GET' }) });
    const routes = renderRoutes(spec, 'svc');
    expect(routes).toContain('async def pair(a_b: str, a_b_2: str) -> None:');
    expect(routes).toContain('async def twice(x: str, x_2: str) -> None:');
    const run = importRoutes(routes, []);
    expect(run).toMatchObject({ code: 0, out: '/a/{a_b}/{a_b_2} pair\n/b/{x}/{x_2} twice' });
    expect(runRuff(run.path)).toBe('clean');
  });
});
