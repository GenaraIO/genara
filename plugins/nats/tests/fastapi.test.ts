import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import fastapiManifestJson from '../../fastapi/plugin.json';
import fastapiModule from '../../fastapi/src/apply';
import { findPython, runRuff } from '../../fastapi/tests/python';
import pydanticManifestJson from '../../pydantic/plugin.json';
import pydanticModule from '../../pydantic/src/apply';
import { buildSpec, buildStack, load, type Spec } from './events-spec';
import { startProcess, testRunningApps } from './running-apps';

const FASTAPI = [{ manifest: load(pydanticManifestJson), module: pydanticModule }, { manifest: load(fastapiManifestJson), module: fastapiModule }];

const render = async (specData?: Spec) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(FASTAPI, specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

describe('genara/nats for FastAPI', () => {
  it('writes a method per event an app sends and a consumer only where one arrives', async () => {
    const { store, log } = await render();
    const shop = store.read('services/shop/app/nats.py')!;
    expect(shop).toContain('    async def send_order_placed(self, payload: Order) -> None:\n        await self._send("order.placed", Order, payload)\n');
    expect(shop).toContain('    async def send_shop_closed(self, payload: str) -> None:\n');
    expect(shop).not.toContain('class EventConsumer');
    const audit = store.read('services/audit/app/nats.py')!;
    expect(audit).toContain('    "order.noted": ("ORDER", "order.noted"),\n');
    expect(audit).toContain('    "ORDER": (["order.noted", "order.placed"], RetentionPolicy.LIMITS),\n');
    expect(audit).toContain('class EventConsumer');
    expect(audit).not.toContain('send_order_placed');
    for (const service of ['shop', 'audit']) {
      expect(store.read(`services/${service}/requirements.txt`)!.split('nats-py>=2.17,<3')).toHaveLength(2);
      expect(store.read(`services/${service}/.env-example`)).toContain('NATS_URL=nats://localhost:4222\n');
      expect(store.read(`services/${service}/app/config.py`)).toContain('validation_alias="NATS_URL"');
      expect(log).toContain(`warn: ${service}: starts only with NATS_URL, which the model does not have`);
    }
  });

  it('is called by the methods of the model, and hands each event to them', async () => {
    const { store } = await render();
    expect(store.read('services/shop/app/routes.py')).toContain('    await nats.send_order_placed(body)\n');
    expect(store.read('services/audit/app/consumers.py')).toContain('        EventHandler("order.placed", Order, handle_order_placed),\n');
  });

  it('writes nothing for an app without events', async () => {
    const { store } = await render(buildSpec([]));
    expect(store.list().filter((path) => path.includes('nats') || path.endsWith('/consumers.py'))).toEqual([]);
  });

  const root = mkdtempSync(join(tmpdir(), 'nats-fastapi-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('is written as ruff formats it', async () => {
    const { store } = await render();
    for (const path of store.list().filter((file) => file.endsWith('.py'))) {
      // Ruff runs beside the file here, and there a file called nats.py would pass for the library.
      const target = join(root, path.replace(/nats\.py$/, 'client.py'));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
      expect(`${path} ${runRuff(target)}`).toBe(`${path} clean`);
    }
  }, 60_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack(FASTAPI));
  });
});

// What stands in the methods of `audit`: the calls the events make, one that fails twice and one that takes its time.
const FILL: Record<string, string> = {
  record: `print("GOT record", data.id, flush=True)
        self.count = getattr(self, "count", 0) + (data.id == "flaky")
        if data.id == "flaky" and self.count < 3:
            raise RuntimeError("not yet")
        if data.id == "slow":
            import asyncio
            await asyncio.sleep(2)
            print("GOT slow end", flush=True)`,
  record_again: 'print("GOT again", data.id, flush=True)',
  read_note: 'print("GOT note", data, flush=True)\n        await self._nats.send_shop_closed(data)',
  close: 'print("GOT close", flush=True)',
};

testRunningApps('FastAPI', true, {
  parent: tmpdir(),
  render: async (specData) => (await render(specData)).store,
  fill(path, source) {
    // What the model has no value for.
    if (path.endsWith('shop/app/routes.py')) return source.replace('send_order_noted()', 'send_order_noted(body.id)');
    if (!path.endsWith('audit/app/functions.py')) return source;
    let filled = source;
    // The docstring of a method: its head up to the colon, then a line in three quotes, and what follows up to the next method.
    for (const [method, body] of Object.entries(FILL)) filled = filled.replace(new RegExp(`(async def ${method}\\(.*\\) -> .*:\n) +""".*"""(\n {8}.*)*`), (_text, head: string) => `${head}        ${body}`);
    return filled;
  },
  start: (folder, env) => startProcess([...findPython(['fastapi[standard]>=0.166,<1', 'nats-py>=2.17,<3', 'pydantic-settings>=2.6,<3'], ['fastapi', 'uvicorn', 'nats', 'pydantic_settings']), '-m', 'app.main'], folder, env),
});
