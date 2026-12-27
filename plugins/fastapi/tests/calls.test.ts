import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connectionsOf, ep, ev, fn, runStack } from '@genara-io/plugin-testing';
import { addFunction, buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import { stack } from './fixtures';
import { findPython, runRuff } from './python';

type Spec = ReturnType<typeof buildCallsSpec>;
type Pairs = Parameters<typeof buildCallsSpec>[0];

const FUNCTIONS = 'services/shop/app/functions.py';
const ROUTES = 'services/shop/app/routes.py';

const render = async (spec: Spec) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(spec as never));
  expect(result.errors).toEqual([]);
  // The copy of the model holds the connections, which is what differs.
  const files = Object.fromEntries(store.list().filter((path) => path !== '.genara/spec.json').map((path) => [path, store.read(path)!]));
  return { files, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

/** The lines of the body of a method behind its docstring. */
const readBody = (source: string, method: string): string[] => {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line.trim().startsWith(`async def ${method}(`));
  expect(start).toBeGreaterThan(-1);
  const docstring = lines.findIndex((line, index) => index > start && line.trim().startsWith('"""'));
  const indent = lines[docstring]!.length - lines[docstring]!.trimStart().length;
  const rest = lines.slice(docstring + 1);
  const end = rest.findIndex((line) => line !== '' && line.length - line.trimStart().length < indent);
  return rest.slice(0, end < 0 ? undefined : end).map((line) => line.trim()).filter(Boolean);
};

const listNew = (after: string, before: string): string[] => after.split('\n').filter((line) => !before.split('\n').includes(line));

const root = mkdtempSync(join(tmpdir(), 'fastapi-calls-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (files: Record<string, string>, folder: string): string => {
  for (const [path, text] of Object.entries(files)) {
    const target = join(root, folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return join(root, folder);
};

describe('the functions of a service', () => {
  it('are methods of one class with their types and an empty body', async () => {
    const { files } = await render(buildCallsSpec([]));
    expect(files[FUNCTIONS]).toContain('class Functions:\n');
    expect(files[FUNCTIONS]).toContain('    async def update_thing(self, data: UpdateThingInput) -> Order:\n        """update thing."""\n');
    expect(files['services/audit/app/functions.py']).toContain('    async def record(self, data: Order) -> None:\n        """record."""\n');
    expect(files['services/shop/app/schemas.py']).toContain('class UpdateThingInput(BaseModel):');
    expect(files['services/shop/README.md']).toContain('- function "update thing": `update_thing(data: UpdateThingInput)` returns `Order`. update thing.');
    expect(Object.values(files).join('\n')).not.toMatch(/NotImplementedError|not implemented|TODO/i);
  });

  it('take a scalar as one parameter, and nothing without an input', async () => {
    const { files } = await render(
      buildCallsSpec([], (spec) => {
        addFunction(spec, 'scalar', 3, 'by name', 'shop', { inputDataTypeId: 'dt-string', outputDataTypeId: 'dt-number' });
        addFunction(spec, 'bare', 4, 'bare', 'shop', { inputDataTypeId: 'empty' });
        addFunction(spec, 'none', 5, 'none', 'shop');
      }),
    );
    expect(files[FUNCTIONS]).toContain('async def by_name(self, data: str) -> float:');
    expect(files[FUNCTIONS]).toContain('async def bare(self, data: Empty) -> None:');
    expect(files[FUNCTIONS]).toContain('async def none(self) -> None:');
  });

  it('have a valid name of their own that another function does not change', async () => {
    const names = (spec: Spec): void => {
      addFunction(spec, 'umlaut', 3, 'authdb Passwort prüfen', 'shop');
      addFunction(spec, 'twin', 4, 'updateThing', 'shop');
      addFunction(spec, 'cyrillic', 5, 'проверить', 'shop');
      addFunction(spec, 'keyword', 6, 'import', 'shop');
    };
    const before = (await render(buildCallsSpec([], names))).files[FUNCTIONS]!;
    expect(before).toContain('async def authdb_passwort_prufen(self)');
    expect(before).toContain('async def update_thing_2(self)');
    expect(before).toMatch(/async def run_[0-9a-z_]+\(self\)/); // run and six characters of the hash
    expect(before).not.toContain('async def import(');

    const after = (await render(buildCallsSpec([], (spec) => (names(spec), addFunction(spec, 'a-late', 9, 'updateThing', 'shop'))))).files[FUNCTIONS]!;
    expect(listNew(after, before)).toEqual(['    async def update_thing_3(self) -> None:']);
  });

  it('change nothing of a project that has none', async () => {
    const { files } = await render(buildCallsSpec([], (spec) => void (spec.functions = {})));
    expect(files[FUNCTIONS]).toBeUndefined();
    expect(files['services/shop/README.md']).not.toContain('function');
  });
});

describe('the calls of the connections', () => {
  it('stand in the caller, for endpoints and functions of its own service and of others', async () => {
    const { files } = await render(buildCallsSpec([[ep('patchOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [fn('update'), ep('getOrder')], [fn('record'), ep('writeLog')]]));
    expect(readBody(files[FUNCTIONS]!, 'update_thing')).toEqual(['from app.routes import get_order', 'await get_order(id=data.id)']);
    expect(readBody(files[ROUTES]!, 'place_order')).toEqual(['await audit.write_log(body=body)']);
    expect(readBody(files[ROUTES]!, 'patch_order')).toEqual(['await functions.update_thing(UpdateThingInput(projectId=project_id, id=id, dto=body))']);
    expect(files[ROUTES]).toContain('functions: Annotated[Functions, Depends()]');
  });

  it('hand over the input whole when the caller holds one, and leave out what it has no value for', async () => {
    const pairs: Pairs = [[ep('writeLog'), fn('record')], [fn('nightly'), fn('update')], [fn('nightly'), ep('getOrder')], [ep('getOrder'), fn('update')]];
    const { files } = await render(buildCallsSpec(pairs, (spec) => addFunction(spec, 'nightly', 3, 'nightly', 'shop')));
    expect(readBody(files['services/audit/app/routes.py']!, 'write_log')).toEqual(['await functions.record(body)']);
    expect(readBody(files[FUNCTIONS]!, 'nightly')).toEqual(['from app.routes import get_order', 'await get_order(functions=self)', 'await self.update_thing(UpdateThingInput())']);
    // The one text it holds is the id by name, and the only text there is for the project.
    expect(readBody(files[ROUTES]!, 'get_order')).toEqual(['await functions.update_thing(UpdateThingInput(projectId=id, id=id))']);
  });

  it('pass on to a handler of the same app what only FastAPI fills in', async () => {
    const { files } = await render(buildCallsSpec([[ep('patchOrder'), ep('placeOrder')], [ep('placeOrder'), ep('writeLog')]]));
    expect(readBody(files[ROUTES]!, 'patch_order')).toEqual(['await place_order(audit=audit)']);
  });

  it('add one line for a new connection and change no other line of a body', async () => {
    const pairs: Pairs = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')]];
    const before = (await render(buildCallsSpec(pairs))).files[ROUTES]!;
    const after = (await render(buildCallsSpec([[ep('placeOrder'), ep('getOrder')], ...pairs]))).files[ROUTES]!;
    expect(listNew(after, before)).toEqual(['    await get_order()']);
    expect(listNew(before, after)).toEqual([]);
  });

  it('leave a handler without connections byte for byte as it was', async () => {
    const plain = (await render(buildCallsSpec([], (spec) => void (spec.functions = {})))).files[ROUTES]!;
    const { files } = await render(buildCallsSpec([[ep('placeOrder'), fn('update')]]));
    const cut = (source: string): string => source.slice(source.indexOf('@router.patch('));
    expect(cut(files[ROUTES]!)).toBe(cut(plain));
    expect((await render(buildCallsSpec([]))).files[ROUTES]).toBe(plain);
  });

  it('do not move with the order of the connections, and one that leads to itself is none', async () => {
    const pairs: Pairs = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [ep('placeOrder'), ep('getOrder')], [ep('placeOrder'), ep('placeOrder')]];
    const { files } = await render(buildCallsSpec(pairs));
    expect((await render(buildCallsSpec([...pairs].reverse()))).files).toEqual(files);
    expect(readBody(files[ROUTES]!, 'place_order')).toHaveLength(3);
    await assertDeterministic(stack(buildCallsSpec(pairs) as never));
  });

  it('leave out the one that closes a circle, the newest, and name it', async () => {
    const age = (days: number[]) => (spec: Spec): void => Object.values(spec.connections).forEach((entry, index) => void (entry.createdAt = new Date(Date.UTC(2026, 0, days[index]!))));
    const circle: Pairs = [[ep('placeOrder'), fn('update')], [fn('update'), ep('getOrder')], [ep('getOrder'), ep('placeOrder')]];
    const { files, log } = await render(buildCallsSpec(circle, age([1, 2, 3])));
    expect(readBody(files[ROUTES]!, 'place_order')).toHaveLength(1);
    expect(readBody(files[ROUTES]!, 'get_order')).toEqual([]);
    expect(log).toContain('warn: shop: no line stands for "getOrder" of shop -> "placeOrder" of shop: the call closes a circle');

    const other = (await render(buildCallsSpec(circle, age([3, 1, 2])))).files;
    expect(readBody(other[ROUTES]!, 'place_order')).toEqual([]);
    expect(readBody(other[ROUTES]!, 'get_order')).toHaveLength(1);
  });

  it('name a function of another app, which nothing can carry a call to', async () => {
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), fn('record')]]));
    expect(readBody(files[ROUTES]!, 'place_order')).toEqual([]);
    expect(log).toContain('warn: shop: calls "record" of audit, which runs in another app: a function has no route');
  });

  it('say nothing about events without genara/kafka, and count no circle through one', async () => {
    const plain = await render(buildCallsSpec([[fn('update'), ep('placeOrder')]]));
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), ev('placed')], [ev('placed'), fn('update')], [fn('update'), ep('placeOrder')]]));
    expect(files).toEqual(plain.files);
    expect(log).not.toContain('closes a circle');
  });

  it('say nothing about what a cron job starts', async () => {
    const plain = await render(buildCallsSpec([]));
    const spec = buildCallsSpec([], (model) => {
      model.cronJobs = { nightly: { id: 'nightly', name: 'nightly', schedule: '0 3 * * *', serviceId: 'shop' } } as never;
      model.connections = connectionsOf([{ type: 'cronJob', id: 'nightly' } as never, fn('update')]);
    });
    expect((await render(spec)).files[FUNCTIONS]).toBe(plain.files[FUNCTIONS]!);
  });
});

/** Fields no variable can be called, a call longer than a line, names a file has of its own, and every kind of caller. */
const ODD = buildCallsSpec(
  [[ep('patchOrder'), fn('update')], [ep('patchOrder'), fn('odd')], [ep('placeOrder'), fn('wide')], [ep('placeOrder'), ep('writeLog')], [fn('update'), ep('getOrder')], [fn('odd'), ep('placeOrder')], [fn('wide'), fn('functions')], [fn('functions'), ep('getOrder')]],
  (spec) => {
    addFunction(spec, 'odd', 3, 'odd', 'shop', { inputDataTypeId: 'odd' });
    delete spec.fields['odd-x-id'];
    addFunction(spec, 'functions', 4, 'functions', 'shop', { inputDataTypeId: 'wide' });
    addFunction(spec, 'wide', 5, 'audit', 'shop', { inputDataTypeId: 'wide', outputDataTypeId: 'dt-string' });
    spec.dataTypes['wide'] = { ...spec.dataTypes['empty']!, id: 'wide', name: 'WideInput' };
    for (const name of ['theFirstLongIdentifier', 'theSecondLongIdentifier', 'theThirdLongIdentifier', 'theFourthLongIdentifier']) spec.fields[name] = { ...spec.fields['order-id']!, id: name, name, parentDataTypeId: 'wide' };
  },
);

describe('what the calls look like to Python', () => {
  it('is what ruff writes', async () => {
    const { files } = await render(ODD);
    const folder = write(files, 'ruff');
    for (const path of Object.keys(files).filter((file) => file.endsWith('.py'))) expect(`${path} ${runRuff(join(folder, path))}`).toBe(`${path} clean`);
  }, 60_000);

  it('loads, and a request goes through a handler, a function and another handler', async () => {
    const { files } = await render(buildCallsSpec([[ep('patchOrder'), fn('update')], [fn('update'), ep('getOrder')]]));
    files[ROUTES] = files[ROUTES]!.replace('"""Serves GET /orders/{id}."""', 'print("GOT", id)');
    files[FUNCTIONS] = files[FUNCTIONS]!.replace('"""update thing."""', 'print("UPDATE", data.projectId, data.dto.total)');
    const folder = write(files, 'running');
    const python = findPython(['fastapi[standard]>=0.166,<1', 'httpx2>=2.0,<3'], ['fastapi', 'pydantic_settings', 'httpx2']);
    const script = 'from fastapi.testclient import TestClient\nfrom app.main import app\nwith TestClient(app) as client:\n    print(client.patch("/projects/p1/orders/o1", json={"total": 3}).status_code)\n';
    const result = Bun.spawnSync([...python, '-c', script], { cwd: join(folder, 'services/shop') });
    expect(result.stderr.toString()).not.toContain('Traceback');
    expect(result.stdout.toString()).toBe('UPDATE p1 3.0\nGOT o1\n200\n');
  }, 60_000);
});
