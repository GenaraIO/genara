import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, connectionsOf, ep, fn, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { decodeJwt, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildClientSpec } from './client-fixture';
import { type RunningApp, startApp } from './running-app';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const { manifest } = parsed;

const stack = (specData: StackInput['specData']): StackInput => ({
  plugins: [{ manifest, module }],
  services: [],
  spec: stubSpec(),
  specData: { ...specData, plugins: [{ id: 'genara/nestjs', version: manifest.version, configuration: { options: {}, rules: {} } }] } as never,
});

const render = async (specData: StackInput['specData'] = buildClientSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const BILLING = 'services/Billing Service';

describe('genara/nestjs calls to other services as written', () => {
  it('writes a class per service with the connected routes only, and hands it to the services that call', async () => {
    const { store } = await render();
    const orders = store.read(`${BILLING}/src/service-clients/orders.client.ts`)!;
    expect([...orders.matchAll(/^ {2}async (\w+)\(/gm)].map(([, name]) => name)).toEqual(['markPaid', 'exportOrders', 'listShipments', 'createShipment', 'getShipment', 'removeShipment']);
    expect(store.read(`${BILLING}/src/payments/payments.service.ts`)).toContain('constructor(private readonly ordersClient: OrdersClient)');
    expect(store.read(`${BILLING}/src/dto/shipment.dto.ts`)).toContain('export interface Shipment {');
    expect(store.list().filter((path) => path.startsWith(`${BILLING}/src/`) && store.read(path)!.includes("from 'class-"))).toEqual([]);
    expect(store.read(`${BILLING}/.env-example`)).toMatch(/\nORDERS_TIMEOUT_MS=\n[^]*\nORDERS_URL=\n/); // both keys on lines of their own, without a value
    expect(store.list().filter((path) => path.startsWith('services/orders/src/service-clients/'))).toEqual([]);
  });

  it('asks for no token where the other app checks none', async () => {
    const { store } = await render();
    expect(store.read(`${BILLING}/src/service-clients/catalog.client.ts`)).not.toContain('tokens');

    const open = await render(buildClientSpec((spec) => void (spec.connections = connectionsOf([ep('charge'), ep('browse')]))));
    expect(open.store.list().filter((path) => path.endsWith('service-tokens.ts'))).toEqual([]);
    expect(open.store.read(`${BILLING}/package.json`)).not.toContain('oauth2-client');
    expect(open.log.join('\n')).not.toContain('AUTH_');
  });

  it('shows a token to an app of another framework when its plugin says it checks callers', async () => {
    const renderWith = async (contributes: { enforcesAccess?: string[] }): Promise<string> => {
      // A stand-in for genara/fastapi: only its id, its scope and what it enforces matter here.
      const other = parseManifestV2({ manifestVersion: 2, id: 'genara/fastapi', version: '1.23.0', displayName: 'FastAPI', description: 'test double', vendor: 'Genara', engines: { genara: '^2.7.0' }, main: 'src/apply.ts', target: 'service', appliesTo: ['service'], contributes });
      if (!other.ok) throw new Error(other.errors.join('\n'));
      const base = stack(buildClientSpec());
      const reference = (id: string, serviceIds: string[]) => ({ id, version: '1.0.0', configuration: { options: {}, rules: {} }, appliesTo: serviceIds.map((serviceId) => ({ type: 'service', id: serviceId })) });
      const store = new MemoryStore();
      const result = await runStack(store, {
        ...base,
        plugins: [...base.plugins, { manifest: other.manifest, module: { apply: async () => {} } }],
        specData: { ...base.specData, plugins: [reference('genara/nestjs', ['billing', 'catalog']), reference('genara/fastapi', ['orders'])] } as never,
      });
      expect(result.errors).toEqual([]);
      expect(store.read('services/orders/src/main.ts')).toBeNull();
      return store.read(`${BILLING}/src/service-clients/orders.client.ts`)!;
    };
    expect(await renderWith({ enforcesAccess: ['ROLE', 'AUTHENTICATED'] })).toContain("this.tokens.getToken('orders')");
    expect(await renderWith({})).not.toContain('tokens');
  });

  it('shows a token of its own when the calling app checks no callers', async () => {
    const { store } = await render(
      buildClientSpec((spec) => {
        spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id !== 'pay'));
      }),
    );
    const tokens = store.read(`${BILLING}/src/service-clients/service-tokens.ts`)!;
    expect(tokens).toContain('clientCredentials');
    expect(tokens).not.toContain('AuthenticationContext');
    expect(store.list().filter((path) => path.startsWith(`${BILLING}/src/access-control/`))).toEqual([]);
  });

  it('names the user only where a route makes the call: what only functions call, the app calls as itself', async () => {
    const read = async (change: Parameters<typeof buildClientSpec>[0]) => {
      const { store, log } = await render(buildClientSpec(change));
      const client = store.read(`${BILLING}/src/service-clients/orders.client.ts`)!.replace(/\s+/g, ' '); // any run of spaces and line breaks is one space
      // The name of a method and the method of the tokens its call uses.
      const kinds = Object.fromEntries([...client.matchAll(/async (\w+)\((?:(?!async ).)*?this\.tokens\.(\w+)\(/g)].map(([, name, kind]) => [name, kind]));
      return { kinds, log: log.join('\n'), tokens: store.read(`${BILLING}/src/service-clients/service-tokens.ts`)!, readme: store.read(`${BILLING}/README.md`)! };
    };
    const both = await read((spec) => void Object.values(spec.connections).forEach(({ from, to }) => to.id === 'removeShipment' && Object.assign(from, fn('nightly'))));
    // `pay` and `nightly` both list the shipments: the route counts.
    expect(both.kinds).toEqual({ markPaid: 'getToken', exportOrders: 'getToken', listShipments: 'getToken', createShipment: 'getToken', getShipment: 'getToken', removeShipment: 'getOwnToken' });
    expect(both.tokens).toContain('\n  getOwnToken(audience');
    expect(both.readme).toContain('and for what only functions call, the app shows a token of its own');

    const routes = await read(() => undefined);
    expect(new Set(Object.values(routes.kinds))).toEqual(new Set(['getToken']));
    expect(routes.tokens).toContain('private getOwnToken(audience');

    // The app checks its callers and calls orders for none of them.
    const alone = await read((spec) => void Object.values(spec.connections).forEach(({ from, to }) => from.type === 'endpoint' && to.type === 'endpoint' && Object.assign(from, fn('nightly'))));
    expect(new Set(Object.values(alone.kinds))).toEqual(new Set(['getToken']));
    expect(alone.tokens).not.toContain('tokenExchange');
    expect(alone.readme).toContain('only functions call other services, no route does, so it has no user to name');
  });

  it('calls a service in a workload at the address of the workload, below the name of the service', async () => {
    const { store } = await render({ ...buildClientSpec(), workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'catalog'] }]) } as never);
    const client = store.read(`${BILLING}/src/service-clients/orders.client.ts`)!;
    expect(client).toContain("urlKey: 'SHOP_URL'");
    expect(client).toContain("this.tokens.getToken('shop')");
    expect(client).toContain('path: path`/orders/shipments/${');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(buildClientSpec()));
  });
});

type Grant = { grant: string; audience: string };

describe('genara/nestjs calls to other services in running apps', () => {
  const issuer = 'https://id.example.com';
  let identity: Server;
  let orders: RunningApp;
  let billing: RunningApp;
  let alice: string;
  let grants: Grant[] = [];
  let isRefusing = false;
  const listExchanges = (): Grant[] => grants.filter(({ grant }) => grant === 'token-exchange');

  const call = async (path: string, token?: string) => {
    const answer = await fetch(`${billing.base}${path}`, { method: 'POST', headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const key = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    const sign = (audience: string, claims: Record<string, unknown>) =>
      new SignJWT({ iss: issuer, aud: audience, ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    alice = await sign('billing-service', { sub: 'alice', roles: ['admin'], client_id: 'shop-app' });

    identity = createServer(async (request, response) => {
      const answer = (status: number, body: unknown) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.url === '/jwks') return answer(200, { keys: [key] });
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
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
    await new Promise<void>((resolve) => identity.listen(0, resolve));
    const id = `http://localhost:${(identity.address() as AddressInfo).port}`;
    const auth = { AUTH_ISSUER: issuer, AUTH_JWKS_URL: `${id}/jwks` };

    // In the model only `nightly` removes shipments: orders has to see the app alone, also in a request of alice.
    const { store } = await render(buildClientSpec((spec) => void Object.values(spec.connections).forEach(({ from, to }) => to.id === 'removeShipment' && Object.assign(from, fn('nightly')))));
    orders = await startApp(store, 'orders', auth, {
      'src/shipments/shipments.service.ts': `import { AuthenticationContext } from '@nestjs/authentication';
import { ConflictException, Injectable } from '@nestjs/common';
import type { Caller } from '../access-control/token.provider';

@Injectable()
export class ShipmentsService {
  constructor(private readonly authentication: AuthenticationContext<Caller>) {}
  listShipments(query: object) {
    return [{ orderId: JSON.stringify(query), sentAt: new Date(0) }, { orderId: this.authentication.user!.id, sentAt: new Date(1) }];
  }
  createShipment(body: { orderId: string; sentAt: Date }) {
    return { orderId: body.orderId, sentAt: new Date(body.sentAt.getTime() + 1000) };
  }
  getShipment({ id }: { id: string }) {
    if (id === 'locked') throw new ConflictException('internal detail');
    const { service, isDelegated, id: caller } = this.authentication.user!;
    return { orderId: [id, caller, service, isDelegated].join(' '), sentAt: new Date(0) };
  }
  removeShipment({ id }: { id: string }) {
    const { service, isDelegated, id: caller } = this.authentication.user!;
    if ([id, caller, service, isDelegated].join(' ') !== '1 billing-service billing-service false') throw new ConflictException('not the app itself');
  }
}
`,
    });
    const catalog = 'http://localhost:9';
    billing = await startApp(
      store,
      'Billing Service',
      { ...auth, AUTH_TOKEN_URL: `${id}/token`, AUTH_CLIENT_SECRET: 's3cret', ORDERS_URL: `${orders.base}/`, CATALOG_URL: catalog },
      {
        'src/payments/payments.service.ts': `import { Injectable } from '@nestjs/common';
import { OrdersClient } from '../service-clients/orders.client';

@Injectable()
export class PaymentsService {
  constructor(private readonly orders: OrdersClient) {}
  async pay() {
    const [list, one, created, removed] = await Promise.all([
      this.orders.listShipments({ tags: ['a', 'b&c'] }),
      this.orders.getShipment({ id: 'a/b?c' }),
      this.orders.createShipment({ orderId: 'n1', sentAt: new Date(0) }),
      this.orders.removeShipment({ id: '1' }),
    ]);
    const refused = await this.orders.getShipment({ id: '..' }).catch((error: Error) => error.message);
    const locked = await this.orders.getShipment({ id: 'locked' }).catch((error) => ({ status: error.answeredStatus, message: error.message, answer: error.answer }));
    return { list, one, created, removed: removed === undefined, refused, locked, isRead: one.sentAt instanceof Date && list[1].sentAt instanceof Date };
  }
}
`,
        'src/charges/charges.service.ts': `import { Injectable } from '@nestjs/common';
import { OrdersClient } from '../service-clients/orders.client';

@Injectable()
export class ChargesService {
  constructor(private readonly orders: OrdersClient) {}
  charge() {
    return this.orders.getShipment({ id: 'own' });
  }
}
`,
      },
    );
  }, 60_000);

  beforeEach(() => {
    grants = [];
    isRefusing = false;
  });

  afterAll(async () => {
    await billing?.stop();
    await orders?.stop();
    identity?.close();
  });

  // The first one: the app keeps the token of its own for the calls of the tests below.
  it('calls in its own name from a public route, with one token for several requests', async () => {
    const answers = await Promise.all([call('/charges'), call('/charges')]);
    for (const { status, body } of [...answers, await call('/charges')]) expect({ status, name: body.orderId }).toEqual({ status: 201, name: 'own billing-service billing-service false' });
    expect(grants).toEqual([{ grant: 'client_credentials', audience: 'orders' }]);
  });

  it('calls in the name of the user, with one exchanged token for the whole request', async () => {
    const { status, body } = await call('/payments', alice);
    expect({ status, body }).toEqual({
      status: 201,
      body: {
        list: [{ orderId: '{"tags":["a","b&c"]}', sentAt: '1970-01-01T00:00:00.000Z' }, { orderId: 'alice', sentAt: '1970-01-01T00:00:00.001Z' }],
        one: { orderId: 'a/b?c alice billing-service true', sentAt: '1970-01-01T00:00:00.000Z' },
        created: { orderId: 'n1', sentAt: '1970-01-01T00:00:01.000Z' },
        removed: true,
        refused: '".." cannot stand in a path',
        locked: { status: 409, message: 'orders: 409 to GET /shipments/locked', answer: { statusCode: 409, message: 'internal detail', error: 'Conflict' } },
        isRead: true,
      },
    });
    expect(listExchanges()).toEqual([{ grant: 'token-exchange', audience: 'orders' }]);
  });

  it('exchanges anew for the next request', async () => {
    await call('/payments', alice);
    await call('/payments', alice);
    expect(listExchanges()).toHaveLength(2);
  });

  it('answers 502 and no detail when the issuer refuses the exchange', async () => {
    isRefusing = true;
    expect(await call('/payments', alice)).toEqual({ status: 502, body: { statusCode: 502, message: 'Bad Gateway' } });
  });

  it('refuses the user at the other service without the calling one', async () => {
    expect(decodeJwt(alice).aud).toBe('billing-service');
    const answer = await fetch(`${orders.base}/shipments/1`, { headers: { authorization: `Bearer ${alice}` } });
    expect(answer.status).toBe(401);
  });
});
