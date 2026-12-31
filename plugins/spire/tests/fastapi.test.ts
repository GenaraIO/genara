import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import { assertDeterministic } from '@genara-io/plugin-testing';
import { findPython, runRuff } from '@genara/fastapi/tests/python';
import { buildAccessSpec } from '@genara/nestjs/tests/access-fixture';
import { buildClientSpec, callByFunctionOnly } from '@genara/nestjs/tests/client-fixture';
import { buildCallingSpec, buildOpenSpec, Callee, type Caller, testCalls, testRenewal } from './call-cases';
import { CALLERS, Cluster, nameCase, nameStatuses } from './caller-cases';
import { findFreePort } from './free-port';
import { callApp, writeApp } from './running-app';
import { buildStack, DEPLOYMENT, FASTAPI, readTokenWarnings, render, SPIRE } from './stack';

const PLUGINS = [...FASTAPI, ...DEPLOYMENT, SPIRE];

/** `Billing Service` with handlers that call; `guard` is there in one that checks its callers. */
const buildRoutes = (guard: string): string => `import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, Depends
${guard === '' ? '' : 'from app.access_control import read_caller\n'}
from app.schemas import ShipmentKey
from app.service_clients.orders import OrdersClient

router = APIRouter()
Orders = Annotated[OrdersClient, Depends()]


@router.post("/payments"${guard})
async def pay(orders: Orders) -> Any:
    one, _ = await asyncio.gather(orders.get_shipment(ShipmentKey(id="one")), orders.remove_shipment(ShipmentKey(id="1")))
    return one


@router.post("/charges")
async def charge(orders: Orders) -> Any:
    return await orders.get_shipment(ShipmentKey(id="own"))
`;

describe('genara/spire in FastAPI apps', () => {
  const root = mkdtempSync(join(tmpdir(), 'spire-fastapi-'));
  const python = findPython(['fastapi[standard]>=0.166,<1', 'pyjwt[crypto]>=2.14,<3', 'uvicorn[standard]>=0.48,<1', 'httpx2>=2.0,<3', 'authlib>=1.10,<2'], ['fastapi', 'uvicorn', 'jwt', 'cryptography', 'httpx2', 'authlib']);
  const cluster = new Cluster();
  let store: MemoryStore;

  /** An app as its own process, once it answers. */
  const start = async (name: string, env: Record<string, string>, from = store, logic: Record<string, string> = {}) => {
    const folder = mkdtempSync(join(root, 'app-'));
    writeApp(from, name, folder, logic);
    const port = await findFreePort();
    const base = `${env.SPIFFE_MTLS === 'off' ? 'http' : 'https'}://localhost:${port}`;
    const app = Bun.spawn([...python, '-m', 'app.main'], { cwd: folder, env: { ...process.env, ...env, PORT: String(port) }, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' });
    for (let i = 0; i < 300 && app.exitCode === null && !(await callApp(`${base}/openapi.json`, cluster.authority).then(() => true, () => false)); i++) await Bun.sleep(100);
    if (app.exitCode !== null) throw new Error(await new Response(app.stderr).text());
    return { base, stop: async () => (app.kill(), void (await app.exited)) };
  };
  let orders: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    await cluster.start();
    store = await render(PLUGINS, buildAccessSpec());
    orders = await start('orders', { ...cluster.env, SPIFFE_CERT_DIR: cluster.find('orders') });
  }, 90_000);

  afterAll(async () => {
    await orders?.stop();
    cluster.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(CALLERS.map(([certificate, token, statuses]) => ({ name: nameCase(certificate, token), certificate, token, statuses })))('$name', async ({ certificate, token, statuses }) => {
    expect(await cluster.readStatuses(orders.base, certificate, token)).toEqual(nameStatuses(statuses));
  });

  it('takes a renewed certificate over while it runs', async () => {
    const serial = await cluster.readSerial(orders.base);
    cluster.issue('orders');
    expect(await cluster.awaitRenewal(orders.base, serial)).not.toBe(serial);
    expect(await cluster.readStatuses(orders.base, 'billing-service', undefined)).toEqual(nameStatuses([200, 403, 200, 403]));
  }, 20_000);

  it('calls with the current certificate, through httpx and urllib', async () => {
    const script = `import asyncio, sys, urllib.request
import httpx
from app.spire import load_client_context
url = sys.argv[1] + "/orders"
async def call():
    async with httpx.AsyncClient(verify=load_client_context()) as client:
        return (await client.get(url)).status_code
def renew():
    import os, shutil
    for file in ("fullchain.pem", "privkey.pem", "bundle.pem"):
        shutil.copyfile(sys.argv[2] + "/" + file, os.environ["SPIFFE_CERT_DIR"] + "/" + file)
first = asyncio.run(call()), httpx.get(url, verify=load_client_context()).status_code, urllib.request.urlopen(url, context=load_client_context()).status
renew()
print(first, asyncio.run(call()), httpx.get(url, verify=load_client_context()).status_code)`;
    const folder = mkdtempSync(join(root, 'client-'));
    writeApp(store, 'orders', folder);
    const child = Bun.spawnSync([...python, '-c', script, orders.base, cluster.find('two-names')], { cwd: folder, env: { ...process.env, SPIFFE_CERT_DIR: cluster.issue('client') } });
    // A certificate with two names is none: the refusal shows that the next call came with it.
    expect(`${child.stdout.toString()}${child.stderr.toString()}`).toBe('(200, 200, 200) 401 401\n');
  }, 30_000);

  it('does not start without a certificate, and serves HTTP with SPIFFE_MTLS=off', async () => {
    for (const [name, route] of [['orders', '/products'], ['catalog', '/browse']] as const) {
      expect(start(name, { ...cluster.env, SPIFFE_CERT_DIR: '/nowhere' })).rejects.toThrow('on a machine without SPIRE set SPIFFE_MTLS=off');
      const open = await start(name, { ...cluster.env, AUTH_JWKS_URL: 'http://localhost:9/jwks', SPIFFE_MTLS: 'off' });
      expect((await callApp(`${open.base}${route}`, cluster.authority)).status).toBe(200);
      await open.stop();
    }
  }, 60_000);

  it('serves HTTPS in an app that checks no callers, without the packages of the check', async () => {
    expect(store.read('services/catalog/app/spire.py')).not.toContain('cryptography');
    expect(store.read('services/catalog/requirements.txt')).toContain('uvicorn[standard]>=0.48,<1\n');
    const catalog = await start('catalog', { SPIFFE_CERT_DIR: cluster.find('catalog') });
    expect((await callApp(`${catalog.base}/browse`, cluster.authority)).status).toBe(200);
    await catalog.stop();
  }, 60_000);

  describe.each([
    ['checks its callers', buildCallingSpec, ', dependencies=[Depends(read_caller)]'],
    ['checks nobody', buildOpenSpec, ''],
  ] as const)('in an app that %s and calls others', (_, buildSpec, guard) => {
    const callee = new Callee(cluster);
    let caller: Caller & { stop(): Promise<void> };

    beforeAll(async () => {
      const calling = await render(PLUGINS, buildSpec());
      await callee.start();
      const env = guard === '' ? {} : cluster.env;
      const app = await start('Billing Service', { ...env, ...callee.buildEnv(), SPIFFE_CERT_DIR: cluster.issue('billing-service') }, calling, { 'app/routes.py': buildRoutes(guard) });
      caller = { ...app, cluster, callee, renew: () => void cluster.issue('billing-service') };
    }, 60_000);

    afterAll(async () => {
      await caller?.stop();
      await callee.stop();
    });

    if (guard === '') testRenewal(() => caller);
    else testCalls(() => caller, 'exchanged');
  });

  it('asks for no secret, and for the token endpoint only where a token is exchanged', async () => {
    expect(await readTokenWarnings(FASTAPI, buildCallingSpec())).toEqual([expect.stringContaining(' only with AUTH_CLIENT_SECRET, AUTH_TOKEN_URL, which')]);
    expect(await readTokenWarnings(PLUGINS, buildCallingSpec())).toEqual([expect.stringContaining(' only with AUTH_TOKEN_URL, which')]);
    for (const spec of [buildOpenSpec(), buildClientSpec(callByFunctionOnly)]) expect(await readTokenWarnings(PLUGINS, spec)).toEqual([]);
  });

  it('leaves no client secret behind, and the token library only where a token is exchanged', async () => {
    const billing = 'services/Billing Service';
    const [checked, open, alone] = [await render(PLUGINS, buildCallingSpec()), await render(PLUGINS, buildOpenSpec()), await render(PLUGINS, buildClientSpec(callByFunctionOnly))];
    for (const each of [checked, open, alone]) expect(each.list().filter((path) => each.read(path)!.includes('AUTH_CLIENT_SECRET'))).toEqual([]);
    expect(checked.read(`${billing}/requirements.txt`)).toContain('authlib');
    expect(checked.read(`${billing}/README.md`)).toContain('knows this app by its certificate. In a request of a user');
    expect(checked.read(`${billing}/README.md`)).toContain('What only functions call gets no token: this app calls as itself.\n');
    for (const each of [open, alone]) expect(each.read(`${billing}/requirements.txt`)).not.toContain('authlib');
    for (const file of ['.env-example', 'README.md']) expect(alone.read(`${billing}/${file}`)).not.toContain('AUTH_TOKEN_URL');
    for (const file of ['.env-example', 'README.md']) expect(open.read(`${billing}/${file}`)).not.toContain('AUTH_');
  });

  it('is written as ruff formats it', async () => {
    const [alone, calling, open] = [await render([...FASTAPI, SPIRE], buildAccessSpec()), await render(PLUGINS, buildCallingSpec()), await render(PLUGINS, buildOpenSpec())];
    const [routes, functions] = [await render(PLUGINS, buildClientSpec()), await render(PLUGINS, buildClientSpec(callByFunctionOnly))];
    for (const [each, name] of [[store, 'orders'], [store, 'catalog'], [alone, 'orders'], ...[calling, open, routes, functions].map((from) => [from, 'Billing Service'] as const)] as const) {
      const folder = mkdtempSync(join(root, 'ruff-'));
      writeApp(each, name, folder);
      const files = each.list().filter((path) => path.startsWith(`services/${name}/app/`) && path.endsWith('.py'));
      for (const file of files) expect(`${file} ${runRuff(join(folder, file.slice(`services/${name}/`.length)))}`).toBe(`${file} clean`);
    }
  }, 60_000);

  it('tells the README and Docker Compose', async () => {
    expect(store.read('services/orders/README.md')).toContain('\n## Identity\n');
    expect(store.read('services/orders/.env-example')).toEndWith('\nSPIFFE_MTLS=off\n');
    expect(store.read('deployment-config/compose/docker-compose.yaml')!.match(/^ {6}SPIFFE_MTLS: "off"$/gm)).toHaveLength(3);
    expect(store.read('deployment-config/app/values-edge.yaml')).toContain('  mtlsBackends: [Billing Service, catalog, orders]\n');
    await assertDeterministic(buildStack(PLUGINS, buildAccessSpec()));
  });
});
