import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { type ProjectSpecification, ProjectSpecificationSchema } from '@genara-io/model';
import { assertDeterministic, connectionsOf, ep, runStack } from '@genara-io/plugin-testing';
import { stack } from './fixtures';
import { findPython, runRuff } from './python';

const at = '2026-01-01T00:00:00.000Z';
const rows = <T extends object>(entries: Record<string, T>) => Object.fromEntries(Object.entries(entries).map(([id, row]) => [id, { createdAt: at, updatedAt: at, id, ...row }]));
const text = { dataTypeId: 'dt-string', isRequired: true };
const whole = { dataTypeId: 'dt-integer', isRequired: true };

/** `shop` calls `shipping`, whose types carry a text and a number enum in every place a request has. */
const SPEC: ProjectSpecification = ProjectSpecificationSchema.parse({
  createdAt: at,
  updatedAt: at,
  name: 'Enums',
  slug: 'enums',
  services: rows({ shipping: { name: 'shipping' }, shop: { name: 'shop' } }),
  dataTypes: rows({
    'dt-string': { name: 'STRING', isPredefined: true },
    'dt-integer': { name: 'INTEGER', isPredefined: true },
    'dt-depot': { name: 'Depot' },
    'dt-shipment': { name: 'Shipment' },
    'dt-label': { name: 'Label', declarationStyle: 'sqlmodel', declarationStylePlugin: 'genara/sqlmodel' },
    'dt-note': { name: 'Note', declarationStyle: 'dataclass' },
    'dt-key': { name: 'ShipmentKey' },
    'dt-filter': { name: 'ShipmentFilter' },
    'dt-trace': { name: 'TraceHeaders' },
    'dt-form': { name: 'ShipmentForm' },
    // Named like an enum: the type keeps its name.
    'dt-level': { name: 'Level' },
  }),
  enums: rows({
    'en-state': {
      name: 'shipment state',
      description: 'Where it is.',
      kind: 'string',
      members: [{ name: 'In transit', value: 'in-transit', description: 'On its way.' }, { name: 'Handed over', value: 'handed-over' }, { name: '2 days late', value: "it's late" }],
    },
    'en-level': { name: 'Level', kind: 'number', members: [{ name: 'low', value: 1 }, { name: 'high', value: 10 }, { name: 'none', value: -1 }] },
    'en-unused': { name: 'Unused', kind: 'string', members: [{ name: 'a', value: 'a' }] },
  }),
  fields: rows({
    'f-depot-level': { ...whole, name: 'level', parentDataTypeId: 'dt-depot', enumId: 'en-level', enumValues: [1, 10] },
    'f-state': { ...text, name: 'state', parentDataTypeId: 'dt-shipment', enumId: 'en-state', constraints: { maxLength: 3 } },
    'f-level': { ...whole, name: 'level', parentDataTypeId: 'dt-shipment', enumId: 'en-level', enumValues: [1, 10], inheritedFrom: 'dt-depot' },
    'f-past': { ...text, name: 'past', parentDataTypeId: 'dt-shipment', enumId: 'en-state', isArray: true, constraints: { maxItems: 2 } },
    'f-next': { ...text, name: 'next', parentDataTypeId: 'dt-shipment', enumId: 'en-state', isRequired: false, isNullable: true },
    'f-label': { ...text, name: 'label', parentDataTypeId: 'dt-shipment', dataTypeId: 'dt-label', isRequired: false },
    'f-note': { ...text, name: 'note', parentDataTypeId: 'dt-shipment', dataTypeId: 'dt-note', isRequired: false },
    'f-label-state': { ...text, name: 'state', parentDataTypeId: 'dt-label', enumId: 'en-state', enumValues: ['in-transit'] },
    'f-note-state': { ...text, name: 'state', parentDataTypeId: 'dt-note', enumId: 'en-state' },
    'f-key-state': { ...text, name: 'state', parentDataTypeId: 'dt-key', enumId: 'en-state' },
    'f-key-level': { ...whole, name: 'level', parentDataTypeId: 'dt-key', enumId: 'en-level' },
    'f-filter-level': { ...whole, name: 'level', parentDataTypeId: 'dt-filter', enumId: 'en-level', enumValues: [10], isRequired: false },
    'f-filter-states': { ...text, name: 'states', parentDataTypeId: 'dt-filter', enumId: 'en-state', isArray: true },
    'f-trace-id': { ...text, name: 'trace_id', parentDataTypeId: 'dt-trace' },
    'f-trace-level': { ...whole, name: 'level', parentDataTypeId: 'dt-trace', enumId: 'en-level' },
    'f-form-state': { ...text, name: 'state', parentDataTypeId: 'dt-form', enumId: 'en-state' },
    'f-level-name': { ...text, name: 'name', parentDataTypeId: 'dt-level' },
  }),
  endpoints: rows({
    send: { name: 'send', method: 'POST', path: '/shipments', serviceId: 'shipping', bodyDatatypeId: 'dt-shipment' },
    find: { name: 'find', method: 'GET', path: '/shipments', serviceId: 'shipping', queryParamDatatypeId: 'dt-filter', headerDatatypeId: 'dt-trace' },
    move: { name: 'move', method: 'PUT', path: '/shipments/:state/:level', serviceId: 'shipping', pathParamDatatypeId: 'dt-key', formDatatypeId: 'dt-form' },
    rate: { name: 'rate', method: 'POST', path: '/levels', serviceId: 'shipping', bodyDatatypeId: 'dt-level' },
    buy: { name: 'buy', method: 'POST', path: '/buy', serviceId: 'shop' },
  }),
  endpointResponseDataTypeAssociations: rows({
    'r-send': { endpointId: 'send', dataTypeId: 'dt-shipment', httpStatusCode: 201 },
    'r-find': { endpointId: 'find', dataTypeId: 'dt-filter', httpStatusCode: 200 },
    'r-move': { endpointId: 'move', dataTypeId: 'dt-key', httpStatusCode: 200 },
  }),
  connections: connectionsOf([ep('buy'), ep('send')], [ep('buy'), ep('find')], [ep('buy'), ep('move')]),
  flows: {},
  functions: {},
  events: {},
  derivations: {},
  variables: {},
  variableServiceAssociations: {},
});

const render = async (spec: ProjectSpecification = SPEC): Promise<MemoryStore> => {
  const store = new MemoryStore();
  expect((await runStack(store, stack(spec, true))).errors).toEqual([]);
  return store;
};

const root = mkdtempSync(join(tmpdir(), 'fastapi-enums-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function writeService(store: MemoryStore, name: string): string {
  const prefix = `services/${name}/`;
  for (const path of store.list().filter((entry) => entry.startsWith(prefix))) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, store.read(path)!);
  }
  return join(root, 'services', name);
}

describe('genara/fastapi enums as written', () => {
  it('writes a class per enum in use, and one per field that allows only some of its values', async () => {
    const schemas = (await render()).read('services/shipping/app/schemas.py')!;
    expect([...schemas.matchAll(/^class (\w+)\((\w+)\):/gm)].map(([, name, base]) => `${name} ${base}`)).toEqual([
      'DepotLevel IntEnum',
      'LabelState StrEnum',
      'LevelEnum IntEnum',
      'ShipmentFilterLevel IntEnum',
      'ShipmentState StrEnum',
      'Label SQLModel',
      'Shipment BaseModel',
      'ShipmentFilter BaseModel',
      'TraceHeaders BaseModel',
      'ShipmentKey BaseModel',
      'ShipmentForm BaseModel',
      'Level BaseModel',
    ]);
    expect(schemas).toContain('class ShipmentState(StrEnum):\n    """Where it is."""\n\n    # On its way.\n    IN_TRANSIT = "in-transit"\n    HANDED_OVER = "handed-over"\n    VALUE_2_DAYS_LATE = "it\'s late"\n');
    expect(schemas).toContain('class DepotLevel(IntEnum):\n    LOW = 1\n    HIGH = 10\n');
    expect(schemas).toContain('    state: ShipmentState\n    level: DepotLevel\n    past: Annotated[list[ShipmentState], Field(max_length=2)]\n    next: ShipmentState | None = None\n');
    expect(schemas).toMatch(/^from enum import IntEnum, StrEnum$/m);
  });

  it('gives a class the same name in every service', async () => {
    const schemas = (await render()).read('services/shop/app/schemas.py')!;
    for (const name of ['LevelEnum', 'ShipmentState', 'DepotLevel']) expect(schemas).toContain(`class ${name}(`);
  });

  it('steps aside for a type, for a field and for an import of the same name', async () => {
    const spec = structuredClone(SPEC);
    spec.enums!['en-state']!.name = 'Shipment';
    spec.enums!['en-level']!.name = 'Field';
    spec.fields['f-note-state']!.name = 'ShipmentEnum';
    const schemas = (await render(spec)).read('services/shipping/app/schemas.py')!;
    expect(schemas).toContain('class ShipmentEnum2(StrEnum):');
    expect(schemas).toContain('class FieldEnum(IntEnum):');
    expect(schemas).toContain('    ShipmentEnum: ShipmentEnum2');
  });

  it('is written as ruff formats it', async () => {
    const store = await render();
    for (const name of ['shipping', 'shop']) {
      const folder = writeService(store, name);
      for (const file of ['schemas', 'routes', 'main']) expect(`${file} ${runRuff(join(folder, `app/${file}.py`))}`).toBe(`${file} clean`);
    }
  }, 60_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(SPEC, true));
  });
});

// What the handlers return, in place of nothing; `rate` has no response.
const ANSWERS = { send: 'body', find: 'ShipmentFilter(level=query.level, states=[ShipmentState.IN_TRANSIT] if headers.trace_id == "t-1" else [])', move: 'ShipmentKey(state=form.state, level=path.level)' };

const CALLS = `import asyncio
import json

import httpx2

from app.schemas import (
    LevelEnum,
    DepotLevel,
    Shipment,
    ShipmentFilter,
    ShipmentForm,
    ShipmentKey,
    ShipmentState,
    TraceHeaders,
)
from app.service_clients.shipping import ShippingClient


async def main():
    async with httpx2.AsyncClient() as http:
        client = ShippingClient(http)
        sent = await client.send(Shipment(state="in-transit", level=DepotLevel.HIGH, past=[ShipmentState.HANDED_OVER]))
        found = await client.find(
            ShipmentFilter(level=10, states=["in-transit", "it's late"]), TraceHeaders(trace_id="t-1", level=LevelEnum.NONE)
        )
        moved = await client.move(ShipmentKey(state="it's late", level=-1), ShipmentForm(state="handed-over"))
        print(json.dumps([repr(sent.state), repr(sent.level), repr(found.level), repr(found.states), repr(moved.state), repr(moved.level)]))


asyncio.run(main())
`;

describe('genara/fastapi enums in the running app', () => {
  const python = findPython(['fastapi[standard]>=0.166,<1', 'httpx2>=2.0,<3', 'sqlmodel>=0.0.22,<1'], ['fastapi', 'uvicorn', 'httpx2', 'sqlmodel']);
  let app: Bun.Subprocess<'ignore', 'ignore', 'ignore'>;
  let base: string;
  let shop: string;

  beforeAll(async () => {
    const store = await render();
    const folder = writeService(store, 'shipping');
    shop = writeService(store, 'shop');
    let routes = readFileSync(join(folder, 'app/routes.py'), 'utf8').replace(/from app\.schemas import /, 'from app.schemas import ShipmentState, ');
    for (const [name, answer] of Object.entries(ANSWERS)) {
      const before = routes;
      // The one-line docstring that is the whole body of the handler.
      routes = routes.replace(new RegExp(`(async def ${name}\\([^]*?"""[^\\n]*""")`), `$1\n    return ${answer}`);
      expect(routes).not.toBe(before);
    }
    writeFileSync(join(folder, 'app/routes.py'), routes);
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const { port: free } = probe.address() as AddressInfo;
        probe.close(() => resolve(free));
      });
    });
    base = `http://localhost:${port}`;
    app = Bun.spawn([...python, '-m', 'app.main'], { cwd: folder, env: { ...process.env, PORT: String(port) }, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
    for (let i = 0; i < 600 && app.exitCode === null && !(await fetch(base).then(() => true, () => false)); i++) await Bun.sleep(100);
  }, 90_000);

  afterAll(async () => {
    app?.kill();
    await app?.exited;
  });

  const send = async (path: string, init: RequestInit = {}) => {
    const answer = await fetch(`${base}${path}`, init);
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };
  const post = (body: object) => send('/shipments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const move = (path: string, state: string) => send(path, { method: 'PUT', body: new URLSearchParams({ state }) });
  const trace = { trace_id: 't-1', level: '-1' };
  const shipment = { state: 'in-transit', level: 10, past: [] };

  it('takes the values and answers with them', async () => {
    const full = { ...shipment, past: ['handed-over'], next: "it's late", label: { state: 'in-transit' }, note: { state: 'handed-over' } };
    expect(await post(full)).toEqual({ status: 201, body: full });
    expect(await send('/shipments?level=10&states=in-transit', { headers: trace })).toEqual({ status: 200, body: { level: 10, states: ['in-transit'] } });
    expect(await move('/shipments/in-transit/-1', 'handed-over')).toEqual({ status: 200, body: { state: 'handed-over', level: -1 } });
  });

  it.each([
    ['a body', () => post({ ...shipment, state: 'lost' })],
    ['a body, a value the field leaves out', () => post({ ...shipment, level: -1 })],
    ['a list', () => post({ ...shipment, past: ['lost'] })],
    ['a longer list than allowed', () => post({ ...shipment, past: ['in-transit', 'in-transit', 'in-transit'] })],
    ['an optional field', () => post({ ...shipment, next: 'lost' })],
    ['a SQLModel type, a value the field leaves out', () => post({ ...shipment, label: { state: 'handed-over' } })],
    ['a dataclass', () => post({ ...shipment, note: { state: 'lost' } })],
    ['a query', () => send('/shipments?states=lost', { headers: trace })],
    ['a query, a value the field leaves out', () => send('/shipments?level=1&states=in-transit', { headers: trace })],
    ['a header', () => send('/shipments?states=in-transit', { headers: { ...trace, level: '2' } })],
    ['a path', () => move('/shipments/lost/1', 'handed-over')],
    ['a number in a path', () => move('/shipments/in-transit/2', 'handed-over')],
    ['a form', () => move('/shipments/in-transit/1', 'lost')],
  ])('refuses another value in %s', async (_name, call) => {
    expect((await call()).status).toBe(422);
  });

  it('reads a header by the name the model has', async () => {
    expect((await send('/shipments?states=in-transit', { headers: { 'trace-id': 't-1', level: '1' } })).status).toBe(422);
  });

  it('serves no description of itself', async () => {
    for (const path of ['/docs', '/redoc', '/openapi.json']) expect((await send(path)).status).toBe(404);
  });

  it('carries the members through a client of another service and back', () => {
    writeFileSync(join(shop, 'calls.py'), CALLS);
    const result = Bun.spawnSync([...python, 'calls.py'], { cwd: shop, env: { ...process.env, SHIPPING_URL: base } });
    expect(result.stderr.toString()).toBe('');
    expect(JSON.parse(result.stdout.toString())).toEqual([
      "<ShipmentState.IN_TRANSIT: 'in-transit'>",
      '<DepotLevel.HIGH: 10>',
      '<ShipmentFilterLevel.HIGH: 10>',
      "[<ShipmentState.IN_TRANSIT: 'in-transit'>]",
      "<ShipmentState.HANDED_OVER: 'handed-over'>",
      '<LevelEnum.NONE: -1>',
    ]);
  });
});
