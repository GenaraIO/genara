import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connectionsOf, ep, runStack, workloadsOf } from '@genara-io/plugin-testing';
import { decodeJwt, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { buildClientSpec, callByFunctionOnly, removeByFunction } from '../../nestjs/tests/client-fixture';
import { stack } from './fixtures';
import { findPython, runRuff } from './python';

type Spec = ReturnType<typeof buildClientSpec>;

const BILLING = 'services/Billing Service';
const CLIENTS = `${BILLING}/app/service_clients`;

const render = async (spec: Spec = buildClientSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(spec));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

/** `Billing Service` without its route for signed-in callers: it checks nobody, and calls from a public route. */
const buildUncheckedSpec = (): Spec =>
  buildClientSpec((spec) => {
    spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id !== 'pay'));
  });

const root = mkdtempSync(join(tmpdir(), 'fastapi-clients-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Writes a rendered service to disk and returns its folder. */
function writeService(store: MemoryStore, folder: string): string {
  for (const path of store.list().filter((entry) => entry.startsWith(`${BILLING}/`))) {
    const target = join(root, folder, path.slice(BILLING.length + 1));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, store.read(path)!);
  }
  return join(root, folder);
}

describe('genara/fastapi calls to other services as written', () => {
  it('writes a class per service with the connected routes only, named like the handlers of that service', async () => {
    const { store } = await render();
    const orders = store.read(`${CLIENTS}/orders.py`)!;
    const names = [...orders.matchAll(/^ {4}async def (\w+)\(/gm)].map(([, name]) => name!);
    expect(names).toEqual(['mark_paid', 'export_orders', 'list_shipments', 'create_shipment', 'get_shipment', 'remove_shipment']);
    const routes = store.read('services/orders/app/routes.py')!;
    for (const name of names) expect(routes).toContain(`async def ${name}(`);
    expect(orders).toContain('async def get_shipment(self, path: ShipmentKey) -> Shipment:');
    expect(orders).toContain('return await self._call("GET", f"/shipments/{encode_segment(path.id)}", returns=Shipment)');
    expect(orders).toContain('async def remove_shipment(self, path: ShipmentKey) -> None:');
    expect(store.read(`${BILLING}/app/schemas.py`)).toContain('class Shipment(BaseModel):');
    expect(store.read(`${BILLING}/requirements.txt`)).toMatch(/^authlib>=1\.10,<2$[^]*^fastapi\[standard\]>=0\.166,<1$[^]*^httpx2>=2\.0,<3$/m);
  });

  it('takes a client in the handler that calls the service, and says in the README where that service is', async () => {
    const { store } = await render();
    const routes = store.read(`${BILLING}/app/routes.py`)!;
    expect(routes).toContain('from app.service_clients.catalog import CatalogClient\n');
    expect(routes).toContain('catalog: Annotated[CatalogClient, Depends()]');
    expect(routes).toMatch(/^ {4}await orders\.\w+\(/m); // a call in the body of a handler
    expect(store.read(`${BILLING}/README.md`)).toContain('- catalog: its address in `CATALOG_URL`');
    expect(store.read(`${BILLING}/README.md`)).toContain("cd 'services/Billing Service'\n");
  });

  it('writes nothing into a service that calls none', async () => {
    const { store } = await render();
    for (const name of ['orders', 'catalog']) {
      expect(store.list().filter((path) => path.startsWith(`services/${name}/app/service_clients`))).toEqual([]);
      expect(store.read(`services/${name}/requirements.txt`)).not.toMatch(/httpx2|authlib/);
      expect(store.read(`services/${name}/README.md`)).not.toContain('Calls to other services');
      expect(store.read(`services/${name}/.env-example`)).not.toContain('_URL=\n\n#');
    }
    expect(store.read('services/orders/app/access_control.py')).not.toContain('is_valid_token');
  });

  it('asks for no token where the other app checks none', async () => {
    const { store } = await render();
    expect(store.read(`${CLIENTS}/catalog.py`)).not.toContain('tokens');

    const open = await render(buildClientSpec((spec) => void (spec.connections = connectionsOf([ep('charge'), ep('browse')]))));
    expect(open.store.read(`${CLIENTS}/service_tokens.py`)).toBeNull();
    expect(open.store.read(`${BILLING}/requirements.txt`)).not.toContain('authlib');
    expect(open.store.read(`${BILLING}/.env-example`)).toContain('CATALOG_URL=\n');
    expect(open.log.join('\n')).not.toContain('AUTH_');
  });

  it('knows of no caller in a service that checks none', async () => {
    const { store } = await render(buildUncheckedSpec());
    const tokens = store.read(`${CLIENTS}/service_tokens.py`)!;
    expect(tokens).toContain('client_credentials');
    expect(tokens).not.toContain('token-exchange');
    expect(store.read(`${BILLING}/app/access_control.py`)).toBeNull();
  });

  it('names the user only where a route makes the call: what only functions call, the app calls as itself', async () => {
    const both = (await render(buildClientSpec(removeByFunction))).store;
    const client = both.read(`${CLIENTS}/orders.py`)!;
    expect(client).toContain('lambda: tokens.get_app_token("orders")');
    expect(client).toContain('await self._itself._call("DELETE", ');
    // `pay` and `nightly` both list the shipments: the route counts.
    expect(client.match(/self\._itself\._call\(/g)).toHaveLength(1); // a call the app makes as itself
    expect(both.read(`${BILLING}/README.md`)).toContain('What only functions call gets a token of the app alone, in every request.');

    const routes = (await render()).store;
    for (const file of ['orders.py', 'service_tokens.py']) expect(routes.read(`${CLIENTS}/${file}`)).not.toMatch(/_itself|get_app_token/);

    // The app checks its callers and calls orders for none of them.
    const alone = (await render(buildClientSpec(callByFunctionOnly))).store;
    expect(alone.read(`${CLIENTS}/service_tokens.py`)).not.toContain('token-exchange');
    expect(alone.read(`${BILLING}/app/access_control.py`)).not.toContain('is_valid_token');
    expect(alone.read(`${BILLING}/README.md`)).toContain('only functions call other services, no route does, so it has no user to name');
  });

  it('names the variables until the model has them', async () => {
    const before = await render();
    expect(before.store.read(`${BILLING}/.env-example`)).toContain('# Secret: supplied by the deployment, not set in Genara.\nAUTH_CLIENT_SECRET=\n');
    expect(before.store.read(`${BILLING}/.env-example`)).toContain('ORDERS_URL=\n');
    expect(before.log).toContainEqual(expect.stringMatching(/^warn: Billing Service: gets its tokens for other services only with AUTH_CLIENT_SECRET, AUTH_TOKEN_URL,/));
    const after = await render(
      buildClientSpec((spec) => {
        for (const name of ['AUTH_TOKEN_URL', 'AUTH_CLIENT_SECRET']) {
          spec.variables[name] = { id: name, name, value: '', kind: 'secret' } as Spec['variables'][string];
          spec.variableServiceAssociations[name] = { id: name, variableId: name, serviceId: 'billing' } as Spec['variableServiceAssociations'][string];
        }
      }),
    );
    expect(after.log.join('\n')).not.toContain('AUTH_CLIENT_SECRET');
  });

  it('calls a service in a workload at the address of the workload, below the name of the service', async () => {
    const { store } = await render({ ...buildClientSpec(), workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'catalog'] }]) } as never);
    const client = store.read(`${CLIENTS}/orders.py`)!;
    expect(client).toContain('"SHOP_URL"');
    expect(client).toContain('tokens.get_token("shop")');
    expect(client).toContain('f"/orders/shipments/{encode_segment(path.id)}"');
  });

  it('keeps names apart: parameters, modules and braces in a path', async () => {
    const { store } = await render(
      buildClientSpec((spec) => {
        spec.services.catalog!.name = 'service tokens';
        spec.endpoints.browse = { ...spec.endpoints.browse!, path: '/{odd}/:self/:encode_segment', bodyDatatypeId: 'dt-shipment', queryParamDatatypeId: 'dt-filter' };
      }),
    );
    const client = store.read(`${CLIENTS}/service_tokens_2.py`)!;
    expect(client).toContain('async def browse(self, self_2: str, encode_segment: str, query: ShipmentFilter, body: Shipment) -> Any:');
    expect(client).toContain('f"/{{odd}}/{encode_segment_2(self_2)}/{encode_segment_2(encode_segment)}"');
    const file = join(root, 'names.py');
    writeFileSync(file, client);
    expect(runRuff(file)).toBe('clean');
  });

  it('is written as ruff formats it, with and without callers of its own', async () => {
    for (const [name, spec] of [['checked', buildClientSpec()], ['mixed', buildClientSpec(removeByFunction)], ['functions', buildClientSpec(callByFunctionOnly)], ['unchecked', buildUncheckedSpec()]] as const) {
      const folder = writeService((await render(spec)).store, `ruff-${name}`);
      const files = readdirSync(join(folder, 'app'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.py'));
      expect(files).toContain('service_clients/service_tokens.py');
      for (const file of files) expect(`${name} ${file} ${runRuff(join(folder, 'app', file))}`).toBe(`${name} ${file} clean`);
    }
  }, 60_000);

  it('passes mypy --strict, whatever a service answers with', async () => {
    const spec = buildClientSpec((each) => {
      const answer = (endpointId: string, dataTypeId: string, isArray: boolean) =>
        ({ ...Object.values(each.endpointResponseDataTypeAssociations)[0]!, id: endpointId, endpointId, dataTypeId, isArray, httpStatusCode: 200 });
      each.dataTypes['dt-unknown'] = { ...each.dataTypes['dt-date']!, id: 'dt-unknown', name: 'UNKNOWN' };
      each.endpointResponseDataTypeAssociations = Object.fromEntries(
        [answer('listShipments', 'dt-unknown', true), answer('createShipment', 'dt-unknown', false), answer('getShipment', 'dt-date', false)].map((row) => [row.id, row]),
      ) as Spec['endpointResponseDataTypeAssociations'];
    });
    const packages = ['fastapi[standard]>=0.166,<1', 'pyjwt[crypto]>=2.14,<3', 'httpx2>=2.0,<3', 'authlib>=1.10,<2', 'mypy'];
    const python = findPython(packages, ['mypy', 'fastapi', 'jwt', 'httpx2', 'authlib']);
    for (const [name, each] of [['checked', buildClientSpec()], ['mixed', buildClientSpec(removeByFunction)], ['functions', buildClientSpec(callByFunctionOnly)], ['unchecked', buildUncheckedSpec()], ['answers', spec]] as const) {
      const folder = writeService((await render(each)).store, `mypy-${name}`);
      const result = Bun.spawnSync([...python, '-m', 'mypy', '--strict', '--no-color-output', '--python-version', '3.13', '--cache-dir', join(root, 'mypy-cache'), 'app'], { cwd: folder });
      // A call says where the caller holds no value for a parameter: that is for the person who writes the method.
      // Leaves out an error of that kind in app/routes.py or app/functions.py.
      const errors = `${result.stdout}${result.stderr}`.split('\n').filter((line) => line.includes(': error: ') && !/^app\/(routes|functions)\.py:.*\[call-arg\]$/.test(line));
      expect(`${name}: ${errors.join('\n')}`).toBe(`${name}: `);
      expect(result.stdout.toString()).toMatch(/^(Success|Found)/m); // the last line of a run that came to its end
    }
  }, 120_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(buildClientSpec()));
  });
});

type Grant = { grant: string; audience: string };
type Seen = { method: string; url: string; authorization?: string; body: string };

const ROUTES = `import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.access_control import read_caller
from app.schemas import Shipment, ShipmentFilter, ShipmentKey
from app.service_clients.catalog import CatalogClient
from app.service_clients.orders import OrdersClient
from app.service_clients.service_client import ServiceCallError

router = APIRouter()

Orders = Annotated[OrdersClient, Depends()]


@router.post("/payments", dependencies=[Depends(read_caller)])
async def pay(orders: Orders) -> dict[str, Any]:
    listed, one, created, removed = await asyncio.gather(
        orders.list_shipments(ShipmentFilter(tags=["a", "b&c"])),
        orders.get_shipment(ShipmentKey(id="a/b?c")),
        orders.create_shipment(Shipment(orderId="n1", sentAt="1970-01-01T00:00:00Z")),
        orders.remove_shipment(ShipmentKey(id="1")),
    )
    refused = []
    for value in ("..", ""):
        try:
            await orders.get_shipment(ShipmentKey(id=value))
        except ValueError as error:
            refused.append(str(error))
    try:
        await orders.get_shipment(ShipmentKey(id="locked"))
    except ServiceCallError as error:
        locked = [str(error), error.answered_status, error.answer]
    return {
        "types": [type(listed[0]).__name__, type(one).__name__, type(created.sentAt).__name__],
        "one": one.orderId,
        "removed": removed,
        "refused": refused,
        "locked": locked,
    }


@router.post("/charges")
async def charge(orders: Orders) -> Any:
    return await orders.get_shipment(ShipmentKey(id="own"))


@router.post("/failing/{id}")
async def fail(orders: Orders, id: str) -> Any:
    return await orders.get_shipment(ShipmentKey(id=id))


@router.post("/browse")
async def browse(catalog: Annotated[CatalogClient, Depends()]) -> Any:
    return await catalog.browse()
`;

describe('genara/fastapi calls to other services in the running app', () => {
  const issuer = 'https://id.example.com';
  const python = findPython(['fastapi[standard]>=0.166,<1', 'pyjwt[crypto]>=2.14,<3', 'httpx2>=2.0,<3', 'authlib>=1.10,<2'], ['fastapi', 'uvicorn', 'jwt', 'cryptography', 'httpx2', 'authlib']);
  let identity: Server;
  let other: Server;
  let app: Bun.Subprocess<'ignore', 'pipe', 'pipe'>;
  let base: string;
  let folder: string;
  let environment: Record<string, string | undefined>;
  let alice: string;
  let foreign: string;
  let grants: Grant[] = [];
  let seen: Seen[] = [];
  let isRefusing = false;

  const listen = async (server: Server): Promise<string> => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return `http://localhost:${(server.address() as AddressInfo).port}`;
  };
  const readBody = async (request: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString();
  };
  const call = async (path: string, token?: string) => {
    const answer = await fetch(`${base}${path}`, { method: 'POST', headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };
  const listExchanges = () => grants.filter(({ grant }) => grant === 'token-exchange');
  const readActors = (calls = seen) => calls.map(({ authorization }) => decodeJwt(authorization!.slice('Bearer '.length)));

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const key = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    const sign = (audience: string, claims: Record<string, unknown>) =>
      new SignJWT({ iss: issuer, aud: audience, ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    alice = await sign('billing-service', { sub: 'alice', roles: ['admin'], client_id: 'shop-app' });
    foreign = await sign('catalog', { sub: 'alice', roles: ['admin'], client_id: 'shop-app' });

    identity = createServer(async (request, response) => {
      const answer = (status: number, body: unknown) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.url === '/jwks') return answer(200, { keys: [key] });
      const form = new URLSearchParams(await readBody(request));
      const [client, secret] = Buffer.from(request.headers.authorization!.slice('Basic '.length), 'base64').toString().split(':');
      if (client !== 'billing-service' || secret !== 's3cret') return answer(401, { error: 'invalid_client' });
      const audience = form.get('audience')!;
      grants.push({ grant: form.get('grant_type')!.split(':').pop()!, audience });
      if (isRefusing) return answer(400, { error: 'invalid_target' });
      let claims: Record<string, unknown> = { sub: client, client_id: client };
      if (form.has('subject_token')) {
        const { payload } = await jwtVerify(form.get('subject_token')!, publicKey, { issuer, audience: client });
        claims = { sub: payload.sub, roles: payload.roles, act: { sub: client } };
      }
      answer(200, { access_token: await sign(audience, claims), token_type: 'Bearer', expires_in: 300 });
    });
    const id = await listen(identity);

    other = createServer(async (request, response) => {
      const { method, url } = request as { method: string; url: string };
      seen.push({ method, url, authorization: request.headers.authorization, body: await readBody(request) });
      const shipment = { orderId: url, sentAt: '1970-01-01T00:00:00.000Z', extra: 1 };
      const answer = (status: number, body: unknown) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (method === 'DELETE') return void response.writeHead(204).end();
      if (url === '/browse') return void response.writeHead(200, { 'content-type': 'text/plain' }).end('plain words');
      if (url.endsWith('/locked')) return answer(409, { message: 'internal detail' });
      if (url.endsWith('/broken')) return void response.writeHead(200, { 'content-type': 'application/json' }).end('{');
      if (url.endsWith('/shapeless')) return answer(200, { orderId: 1 });
      if (url.endsWith('/gone')) return void response.destroy();
      answer(method === 'POST' ? 201 : 200, url.startsWith('/shipments?') ? [shipment] : shipment);
    });
    const orders = await listen(other);

    folder = writeService((await render(buildClientSpec(removeByFunction))).store, 'running');
    writeFileSync(join(folder, 'app/routes.py'), ROUTES);
    const probe = createServer();
    base = await listen(probe);
    await new Promise((resolve) => probe.close(resolve));
    // The secret comes as a file, the way a delivery plugin mounts it.
    mkdirSync(join(folder, 'secrets'));
    writeFileSync(join(folder, 'secrets/AUTH_CLIENT_SECRET'), 's3cret\n');
    environment = { ...process.env, AUTH_ISSUER: issuer, AUTH_JWKS_URL: `${id}/jwks`, AUTH_TOKEN_URL: `${id}/token`, SECRETS_DIR: join(folder, 'secrets'), ORDERS_URL: `${orders}/`, CATALOG_URL: orders, PORT: new URL(base).port };
    app = Bun.spawn([...python, '-m', 'app.main'], { cwd: folder, env: environment, stdin: 'ignore', stdout: 'pipe', stderr: Bun.file(join(root, 'app.log')) as never });
    for (let i = 0; i < 600 && app.exitCode === null && !(await fetch(base).then(() => true, () => false)); i++) await Bun.sleep(100);
    if (app.exitCode !== null) throw new Error(readFileSync(join(root, 'app.log'), 'utf8'));
  }, 90_000);

  beforeEach(() => {
    grants = [];
    seen = [];
    isRefusing = false;
  });

  afterAll(async () => {
    app?.kill();
    await app?.exited;
    identity?.close();
    other?.close();
  });

  it('calls in the name of the user, with one exchanged token for the whole request', async () => {
    expect(await call('/payments', alice)).toEqual({
      status: 200,
      body: {
        types: ['Shipment', 'Shipment', 'datetime'],
        one: '/shipments/a%2Fb%3Fc',
        removed: null,
        refused: ['".." cannot stand in a path', '"" cannot stand in a path'],
        locked: ['orders: 409 to GET /shipments/locked', 409, { message: 'internal detail' }],
      },
    });
    expect(listExchanges()).toEqual([{ grant: 'token-exchange', audience: 'orders' }]);
    for (const claims of readActors(seen.filter(({ method }) => method !== 'DELETE'))) expect(claims).toMatchObject({ sub: 'alice', aud: 'orders', act: { sub: 'billing-service' } });
    // In the model only `nightly` removes shipments: orders sees the app alone, also in a request of alice.
    const [removal] = readActors(seen.filter(({ method }) => method === 'DELETE'));
    expect(removal).toMatchObject({ sub: 'billing-service', client_id: 'billing-service', aud: 'orders' });
    expect(removal!.act).toBeUndefined();
    expect(seen.map(({ method, url }) => `${method} ${url}`).sort()).toEqual(['DELETE /shipments/1', 'GET /shipments/a%2Fb%3Fc', 'GET /shipments/locked', 'GET /shipments?tags=a&tags=b%26c', 'POST /shipments']);
    expect(JSON.parse(seen.find(({ method }) => method === 'POST')!.body)).toEqual({ orderId: 'n1', sentAt: '1970-01-01T00:00:00Z' });
  });

  it('exchanges anew for the next request', async () => {
    await call('/payments', alice);
    await call('/payments', alice);
    expect(listExchanges()).toHaveLength(2);
  });

  it('exchanges the token of a caller on a public route as well', async () => {
    expect((await call('/charges', alice)).status).toBe(200);
    expect(grants).toEqual([{ grant: 'token-exchange', audience: 'orders' }]);
  });

  it('answers 502 and no detail when the issuer gives no token', async () => {
    isRefusing = true;
    expect(await call('/payments', alice)).toEqual({ status: 502, body: { detail: 'Bad Gateway' } });
    expect(seen.filter(({ method }) => method !== 'DELETE')).toEqual([]);
  });

  it.each(['locked', 'broken', 'shapeless', 'gone'])('answers 502 and no detail when the other service says %s', async (id) => {
    expect(await call(`/failing/${id}`, alice)).toEqual({ status: 502, body: { detail: 'Bad Gateway' } });
  });

  it('calls in its own name without a valid token, with one token for several requests', async () => {
    const answers = await Promise.all([call('/charges'), call('/charges')]);
    // A token for another app is none for this one: it must not reach the issuer.
    for (const { status } of [...answers, await call('/charges', foreign), await call('/charges', 'nonsense')]) expect(status).toBe(200);
    for (const claims of readActors()) expect(claims).toMatchObject({ sub: 'billing-service', client_id: 'billing-service', aud: 'orders' });
    expect(grants.length).toBeLessThanOrEqual(1);
    for (const { grant } of grants) expect(grant).toBe('client_credentials');
  });

  it('shows no token to a service that checks none, and returns its text', async () => {
    expect(await call('/browse', alice)).toEqual({ status: 200, body: 'plain words' as never });
    expect(seen).toEqual([{ method: 'GET', url: '/browse', authorization: undefined, body: '' }]);
    expect(grants).toEqual([]);
  });

  it('writes no token into its log', () => {
    const log = readFileSync(join(root, 'app.log'), 'utf8');
    expect(log).toContain('Uvicorn running');
    expect(log).not.toContain('eyJ');
    expect(log).not.toContain('s3cret');
  });

  it('does not start without the secret once a route takes a client, and loads without it', () => {
    const env = { ...environment, SECRETS_DIR: '', PORT: '0' };
    expect(Bun.spawnSync([...python, '-c', 'import app.main'], { cwd: folder, env }).exitCode).toBe(0);
    const started = Bun.spawnSync([...python, '-m', 'app.main'], { cwd: folder, env, timeout: 30_000 });
    expect(started.exitCode).not.toBe(0);
    expect(started.stderr.toString()).toContain('AUTH_CLIENT_SECRET is not set');
  }, 60_000);
});
