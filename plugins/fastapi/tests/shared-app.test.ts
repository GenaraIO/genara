import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, buildSharedAppSpec, runStack } from '@genara-io/plugin-testing';
import { stack } from './fixtures';
import { findPython, runRuff } from './python';

const APP = 'services/shop/app';
const buildStack = () => {
  const specData = buildSharedAppSpec();
  return { ...stack(specData as never), services: Object.keys(specData.services).map((id) => ({ id })) };
};

async function render(): Promise<Record<string, string>> {
  const store = new MemoryStore();
  expect((await runStack(store, buildStack())).errors).toEqual([]);
  return Object.fromEntries(store.list().filter((path) => path !== '.genara/spec.json').map((path) => [path, store.read(path)!]));
}

// The three services call each other in the process; what the bodies print and send is what the test reads.
const SCRIPT = `
from fastapi.testclient import TestClient
from app.main import app
from app.service_clients.mailer import MailerClient

async def send(self, body):
    print("MAILED", body.id)

MailerClient.send = send
with TestClient(app) as client:
    for path in ["/orders", "/orders/1", "/billing/invoices", "/catalog/items/1", "/invoices"]:
        print(client.get(path).status_code)
    order = {"id": "o1", "total": 3}
    print(client.post("/billing/charges", json=order).status_code)
    print(client.post("/orders", json=order).status_code)
    print(sorted(app.openapi()["paths"]))
`;

describe('the services of a workload in one FastAPI app', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastapi-shared-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('have a file of routes each in one app, and mailer keeps its own', async () => {
    const files = await render();
    expect(Object.keys(files).filter((path) => path.includes('/routes'))).toEqual([
      'services/mailer/app/routes.py', `${APP}/routes/__init__.py`, `${APP}/routes/billing.py`, `${APP}/routes/catalog.py`, `${APP}/routes/orders.py`,
    ]);
    expect(files[`${APP}/routes/billing.py`]).toContain('\n\nasync def charge(');
    expect(Object.keys(files).filter((path) => path.startsWith('services/orders/') || path.startsWith('services/billing/'))).toEqual([]);
    await assertDeterministic(buildStack());
  });

  it('are what ruff writes, start, and call each other in the process', async () => {
    const files = await render();
    files[`${APP}/functions.py`] = files[`${APP}/functions.py`]!.replace('"""Runs catalogReserve."""', 'print("RESERVED", data.id)');
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    for (const path of Object.keys(files).filter((file) => file.startsWith(`${APP}/`) && file.endsWith('.py'))) expect(`${path} ${runRuff(join(root, path))}`).toBe(`${path} clean`);
    const python = findPython(['fastapi[standard]>=0.166,<1', 'httpx2>=2.0,<3'], ['fastapi', 'pydantic_settings', 'httpx2']);
    const result = Bun.spawnSync([...python, '-c', SCRIPT], { cwd: join(root, 'services/shop'), env: { ...process.env, CURRENCY: 'EUR', MAILER_URL: 'http://localhost:9' } });
    expect(result.stderr.toString()).not.toContain('Traceback');
    expect(result.stdout.toString().trim().split('\n')).toEqual([
      '200', '200', '200', '200', '404', '404', 'MAILED o1', 'RESERVED o1', '200',
      "['/billing/invoices', '/catalog/items/{id}', '/orders', '/orders/{id}']",
    ]);
  }, 60_000);
});
