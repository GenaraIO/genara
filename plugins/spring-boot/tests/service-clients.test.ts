import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { decodeJwt, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { buildClientSpec, callByFunctionOnly, removeByFunction } from '../../nestjs/tests/client-fixture';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type App, CLEANUP_MS, hasImage, readLog, runApp, startApp, stopApp } from './running-app';

type Spec = ReturnType<typeof buildClientSpec>;

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest = parsed.manifest;

const stamps = { createdAt: new Date(0), updatedAt: new Date(0) };

/** The fixture plus a form with headers, and a field whose name in JSON is no Java name. */
const buildSpec = (change: (spec: Spec) => void = () => undefined): Spec =>
  buildClientSpec((spec) => {
    const field = (parentDataTypeId: string, name: string, dataTypeId = 'dt-string') =>
      (spec.fields[`${parentDataTypeId}-${name}`] = { ...stamps, id: `${parentDataTypeId}-${name}`, name, parentDataTypeId, dataTypeId, isRequired: false } as Spec['fields'][string]);
    for (const [id, name] of [['dt-label', 'LabelForm'], ['dt-trace', 'TraceHeaders']] as const) spec.dataTypes[id] = { ...stamps, id, name, isPredefined: false } as Spec['dataTypes'][string];
    field('dt-label', 'print_size');
    field('dt-label', 'sentAt', 'dt-date');
    field('dt-trace', 'x-trace-id');
    field('dt-filter', 'page_size');
    spec.endpoints['label'] = { ...stamps, id: 'label', name: 'label', method: 'PUT', path: '/labels/:id', serviceId: 'orders', formDatatypeId: 'dt-label', headerDatatypeId: 'dt-trace' } as Spec['endpoints'][string];
    spec.connections['label'] = { ...stamps, id: 'label', from: { type: 'endpoint', id: 'pay' }, to: { type: 'endpoint', id: 'label' } } as Spec['connections'][string];
    change(spec);
  });

/** Without the route for signed-in callers `Billing Service` checks no tokens. */
const dropCheck = (spec: Spec): void => {
  spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id !== 'pay'));
};

const stack = (specData: Spec): StackInput => ({ plugins: [{ manifest, module }], services: Object.keys(specData.services).map((id) => ({ id })), spec: stubSpec(), specData });

const render = async (specData: Spec = buildSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const ROOT = 'services/Billing Service';
const SOURCES = `${ROOT}/src/main/java/app/billingservice`;

describe('genara/spring-boot calls to other services as written', () => {
  it('writes an interface per service with the connected routes only, and the records they take', async () => {
    const { store } = await render();
    const orders = store.read(`${SOURCES}/clients/OrdersClient.java`)!;
    expect(orders.split('\n').filter((line) => /^ {2}\S/.test(line))).toEqual([
      '  @PutExchange("/orders/{id}/paid")',
      '  void markPaid(@PathVariable("id") String id);',
      '  @GetExchange("/orders/export")',
      '  void exportOrders();',
      '  @GetExchange("/shipments")',
      '  List<Shipment> listShipments(@ModelAttribute ShipmentFilter query);',
      '  @PostExchange("/shipments")',
      '  Shipment createShipment(@RequestBody Shipment body);',
      '  @GetExchange("/shipments/{id}")',
      '  Shipment getShipment(@PathVariable("id") String id);',
      '  @DeleteExchange("/shipments/{id}")',
      '  void removeShipment(@PathVariable("id") String id);',
      '  @PutExchange(url = "/labels/{id}", contentType = "application/x-www-form-urlencoded")',
      '  void label(@PathVariable("id") String id, @RequestHeader TraceHeaders headers, @RequestBody LabelForm form);',
    ]);
    expect(store.list().filter((path) => path.startsWith(`${SOURCES}/model/`)).map((path) => path.split('/').pop())).toEqual(['LabelForm.java', 'Shipment.java', 'ShipmentFilter.java', 'TraceHeaders.java']);
  });

  it('asks for no token where the other app checks none', async () => {
    const { store } = await render();
    expect(store.read(`${SOURCES}/clients/OrdersClient.java`)).toContain('@ClientRegistrationId("orders")');
    expect(store.read(`${SOURCES}/clients/CatalogClient.java`)).not.toContain('ClientRegistrationId');

    const open = await render(buildClientSpec((spec) => void (spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id === 'browse')))));
    const files = open.store.list().filter((path) => path.startsWith(`${SOURCES}/clients/`)).map((path) => path.split('/').pop());
    expect(files).toEqual(['CatalogClient.java', 'ServiceCallException.java', 'ServiceClientConfiguration.java']);
    expect(open.store.read(`${ROOT}/pom.xml`)).not.toContain('oauth2');
    expect(open.store.read(`${SOURCES}/clients/ServiceClientConfiguration.java`)).not.toContain('oauth2');
    expect(open.log.join('\n')).not.toContain('AUTH_');
  });

  it('shows a token of its own when the calling service checks no callers', async () => {
    const { store } = await render(buildSpec(dropCheck));
    const tokens = store.read(`${SOURCES}/clients/TokenConfiguration.java`)!;
    expect(tokens).toContain('CLIENT_CREDENTIALS');
    expect(tokens).not.toContain('TOKEN_EXCHANGE');
    expect(tokens).not.toContain('JwtAuthenticationToken');
    // The starter would close every route of this service.
    expect(store.read(`${ROOT}/pom.xml`)).not.toContain('spring-boot-starter-security');
  });

  it('names the user only where a route makes the call: what only functions call, the service calls as itself', async () => {
    const both = (await render(buildSpec(removeByFunction))).store;
    const orders = both.read(`${SOURCES}/clients/OrdersClient.java`)!;
    expect(orders).toContain('@ClientRegistrationId("orders")\npublic interface');
    // `pay` and `nightly` both list the shipments: the route counts.
    expect(orders.split('TokenConfiguration.ITSELF')).toHaveLength(2);
    expect(orders).toContain('  @ClientRegistrationId(TokenConfiguration.ITSELF + "orders")\n  @DeleteExchange("/shipments/{id}")\n');
    expect(both.read(`${SOURCES}/clients/TokenConfiguration.java`)).toContain('static final String ITSELF = ');

    const routes = (await render()).store;
    for (const file of ['OrdersClient', 'TokenConfiguration']) expect(routes.read(`${SOURCES}/clients/${file}.java`)).not.toContain('ITSELF');

    // The service checks its callers and calls orders for none of them.
    const alone = (await render(buildSpec(callByFunctionOnly))).store;
    expect(alone.read(`${SOURCES}/clients/OrdersClient.java`)).toContain('@ClientRegistrationId("orders")\npublic interface');
    expect(alone.read(`${SOURCES}/clients/TokenConfiguration.java`)).not.toMatch(/TOKEN_EXCHANGE|ITSELF|JwtAuthenticationToken/);
  });

  it('calls a service in a workload at the address of the workload, below the name of the service', async () => {
    const { store } = await render({ ...buildSpec(), workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'catalog'] }]) } as never);
    expect(store.read(`${ROOT}/src/main/resources/application.yml`)).toContain('      orders:\n        base-url: ${SHOP_URL}\n');
    const orders = store.read(`${SOURCES}/clients/OrdersClient.java`)!;
    expect(orders).toContain('@ClientRegistrationId("shop")');
    expect(orders).toContain('@GetExchange("/orders/shipments/{id}")');
  });

  it('names the variables the model lacks', async () => {
    const { store, log } = await render();
    const env = store.read(`${ROOT}/.env-example`)!;
    for (const key of ['AUTH_CLIENT_SECRET', 'AUTH_TOKEN_URL', 'CATALOG_URL', 'ORDERS_URL']) expect(env).toContain(`${key}=\n`);
    expect(log).toContainEqual(expect.stringMatching(/^warn: Billing Service: starts only with AUTH_CLIENT_SECRET, AUTH_TOKEN_URL,/));
  });

  it('writes nothing of it into a service that calls none', async () => {
    const { store } = await render();
    expect(store.list().filter((path) => path.startsWith('services/orders/') && path.includes('/clients/'))).toEqual([]);
    expect(store.read('services/orders/pom.xml')).not.toContain('restclient');
    expect(store.read('services/orders/src/main/resources/application.yml')).not.toContain('  http:');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(buildSpec()));
  });
});

const PAY = `package app.billingservice.web;

import app.billingservice.clients.OrdersClient;
import app.billingservice.clients.ServiceCallException;
import app.billingservice.model.*;
import java.time.LocalDate;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class BillingServiceController {
  private final OrdersClient orders;

  BillingServiceController(OrdersClient orders) {
    this.orders = orders;
  }

  @PostMapping("/charges")
  public Shipment charge() {
    return orders.getShipment("own");
  }

  @PostMapping("/payments")
  public Map<String, Object> pay() {
    Map<String, Object> answer = new LinkedHashMap<>();
    answer.put("list", orders.listShipments(new ShipmentFilter(null, List.of("a", "b&c {d}"), "2")));
    answer.put("one", orders.getShipment("a/b?c %é"));
    answer.put("created", orders.createShipment(new Shipment("n1", LocalDate.of(2026, 1, 2))));
    orders.removeShipment("1");
    orders.label("7", new TraceHeaders("t1"), new LabelForm("A 4", LocalDate.of(2026, 1, 2)));
    List<String> refused = new ArrayList<>();
    for (String id : List.of("..", ".", "")) {
      try {
        orders.getShipment(id);
      } catch (IllegalArgumentException error) {
        refused.add(error.getMessage());
      }
    }
    answer.put("refused", refused);
    for (String id : List.of("locked", "moved", "broken", "closed")) {
      try {
        orders.getShipment(id);
      } catch (ServiceCallException error) {
        answer.put(id, Arrays.asList(error.getService(), error.getMessage(), error.getAnsweredStatus(), error.getAnswer()));
      }
    }
    return answer;
  }
}
`;

// The model has no values for what the function calls with: that is left to whoever writes it.
const usePay = (path: string, source: string): string => (path.endsWith('/BillingServiceController.java') ? PAY : source.replace('ordersClient.listShipments();', 'ordersClient.listShipments(null);').replace('ordersClient.removeShipment();', 'ordersClient.removeShipment("1");'));

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
};

const listen = async (server: Server): Promise<string> => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://host.docker.internal:${(server.address() as AddressInfo).port}`;
};

describe.skipIf(!hasImage)('genara/spring-boot calls to other services in a running app', () => {
  const issuer = 'https://id.example.com';
  let sign: (audience: string, claims: Record<string, unknown>) => Promise<string>;
  let identity: Server;
  let orders: Server;
  let checked: App;
  let open: App;
  let grants: Record<string, string>[] = [];
  let calls: { route: string; token: Record<string, unknown> | undefined; type?: string; trace?: string; body: string; version: string }[] = [];
  let lifetime = 300;
  let isRefusing = false;

  const call = async (app: App, path: string, token?: string) => {
    const answer = await fetch(`${app.base}${path}`, { method: 'POST', headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const key = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    let count = 0;
    sign = (audience, claims) =>
      new SignJWT({ iss: issuer, aud: audience, jti: String(count++), ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);

    const reply = (response: ServerResponse, status: number, body: unknown) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    identity = createServer(async (request, response) => {
      if (request.url === '/jwks') return reply(response, 200, { keys: [key] });
      const form = new URLSearchParams(await readBody(request));
      const [client, secret] = Buffer.from(request.headers.authorization!.slice('Basic '.length), 'base64').toString().split(':');
      if (client !== 'billing-service' || secret !== 's3cret') return reply(response, 401, { error: 'invalid_client' });
      grants.push(Object.fromEntries([...form].filter(([name]) => name !== 'subject_token')));
      if (isRefusing) return reply(response, 400, { error: 'invalid_target', error_description: 'internal detail' });
      let claims: Record<string, unknown> = { sub: client, client_id: client };
      if (form.has('subject_token')) {
        const { payload } = await jwtVerify(form.get('subject_token')!, publicKey, { issuer, audience: client });
        claims = { sub: payload.sub, roles: payload.roles, from: payload.jti, act: { sub: client } };
      }
      reply(response, 200, { access_token: await sign(form.get('audience')!, claims), token_type: 'Bearer', expires_in: lifetime });
    });
    orders = createServer(async (request, response) => {
      const token = request.headers.authorization === undefined ? undefined : decodeJwt(request.headers.authorization.slice('Bearer '.length));
      const route = `${request.method} ${request.url}`;
      calls.push({ route, token, type: request.headers['content-type'], trace: request.headers['x-trace-id'] as string | undefined, body: await readBody(request), version: request.httpVersion });
      const id = request.url!.split('/')[2];
      if (id === 'locked') return reply(response, 409, { detail: 'internal detail' });
      if (id === 'moved') return void response.writeHead(302, { location: '/shipments/1' }).end();
      if (id === 'broken') return void response.writeHead(200, { 'content-type': 'application/json' }).end('{');
      if (id === 'closed') return void request.socket.destroy();
      if (request.method === 'DELETE') return void response.writeHead(204).end();
      if (request.method === 'PUT') return void response.writeHead(200).end();
      const shipment = { orderId: 'o1', sentAt: '2026-01-02T00:00:00.000Z', addedLater: true };
      reply(response, request.method === 'POST' ? 201 : 200, id === undefined && request.method === 'GET' ? [shipment, shipment] : shipment);
    });
    const [id, address] = [await listen(identity), await listen(orders)];
    const env = { AUTH_ISSUER: issuer, AUTH_JWKS_URL: `${id}/jwks`, AUTH_TOKEN_URL: `${id}/token`, AUTH_CLIENT_SECRET: 's3cret', ORDERS_URL: `${address}/`, CATALOG_URL: 'http://localhost:9' };
    // One after the other: both write to the same Maven repository.
    checked = await startApp((await render(buildSpec(removeByFunction))).store, ROOT, env, usePay);
    open = await startApp((await render(buildSpec(dropCheck))).store, ROOT, env, usePay);
  }, 600_000);

  beforeEach(() => {
    grants = [];
    calls = [];
    isRefusing = false;
    lifetime = 300;
  });

  afterAll(() => {
    for (const app of [checked, open]) stopApp(app);
    identity?.close();
    orders?.close();
  }, CLEANUP_MS);

  const listExchanges = () => grants.filter(({ grant_type }) => grant_type !== 'client_credentials');
  const signIn = (claims: Record<string, unknown> = {}) => sign('billing-service', { sub: 'alice', roles: ['admin'], ...claims });
  const SHIPMENT = { orderId: 'o1', sentAt: '2026-01-02' };

  // The first one: the service keeps the token of its own for the calls of the tests below.
  it('calls in its own name from a public route, with one token for several requests', async () => {
    for (const app of [checked, open]) {
      // One about to expire is not used again.
      lifetime = 30;
      grants = [];
      for (let i = 0; i < 2; i++) await call(app, '/charges');
      expect(grants).toHaveLength(2);
      lifetime = 300;
      grants = [];
      calls = [];
      for (let i = 0; i < 3; i++) expect(await call(app, '/charges')).toEqual({ status: 200, body: SHIPMENT });
      expect(grants).toEqual([{ grant_type: 'client_credentials', audience: 'orders' }]);
      for (const { token } of calls) expect(token).toMatchObject({ sub: 'billing-service', client_id: 'billing-service', aud: 'orders' });
    }
  });

  it('sends every kind of input and reads the answers', async () => {
    const { status, body } = await call(checked, '/payments', await signIn());
    expect({ status, body }).toEqual({
      status: 200,
      body: {
        list: [SHIPMENT, SHIPMENT],
        one: SHIPMENT,
        created: SHIPMENT,
        refused: ['".." cannot stand in a path', '"." cannot stand in a path', '"" cannot stand in a path'],
        locked: ['orders', 'orders: 409 to GET /shipments/{id}', 409, '{"detail":"internal detail"}'],
        moved: ['orders', 'orders: 302 to GET /shipments/{id}', 302, ''],
        broken: ['orders', 'orders: no answer to GET /shipments/{id} that can be read', null, null],
        closed: ['orders', 'orders: no answer to GET /shipments/{id} that can be read', null, null],
      },
    });
    expect(calls.slice(0, 5).map(({ route }) => route)).toEqual(['GET /shipments?tags=a&tags=b%26c%20%7Bd%7D&page_size=2', 'GET /shipments/a%2Fb%3Fc%20%25%C3%A9', 'POST /shipments', 'DELETE /shipments/1', 'PUT /labels/7']);
    expect(JSON.parse(calls[2]!.body)).toEqual({ orderId: 'n1', sentAt: '2026-01-02' });
    expect(calls[4]).toMatchObject({ trace: 't1', type: expect.stringContaining('application/x-www-form-urlencoded'), body: 'print_size=A+4&sentAt=2026-01-02' });
    expect(new Set(calls.map(({ version }) => version))).toEqual(new Set(['1.1']));
  });

  it('calls in the name of the user, with one exchanged token for the whole request', async () => {
    await call(checked, '/payments', await signIn());
    expect(listExchanges()).toEqual([
      {
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        audience: 'orders',
      },
    ]);
    // In the model only `nightly` removes shipments: orders sees the service alone, also in a request of alice.
    const [removal] = calls.filter(({ route }) => route.startsWith('DELETE'));
    expect(removal!.token).toMatchObject({ sub: 'billing-service', client_id: 'billing-service', aud: 'orders' });
    expect(removal!.token!.act).toBeUndefined();
    for (const { token } of calls.filter((each) => each !== removal)) expect(token).toMatchObject({ sub: 'alice', aud: 'orders', act: { sub: 'billing-service' } });
  });

  it('shares an exchanged token with no other user and with no other token of the same user', async () => {
    const callers = [['alice', 'first'], ['alice', 'second'], ['bob', 'third'], ['alice', 'first']] as const;
    for (const [sub, jti] of callers) await call(checked, '/charges', await signIn({ sub, jti }));
    expect(calls.map(({ token }) => [token!.sub, token!.from])).toEqual(callers.map((entry) => [...entry]));

    calls = [];
    const many = Array.from({ length: 40 }, (_, index) => [`user${index % 5}`, `token${index}`]);
    await Promise.all(many.map(async ([sub, jti]) => call(checked, '/charges', await signIn({ sub, jti }))));
    expect(calls.map(({ token }) => `${token!.sub} ${token!.from}`).sort()).toEqual(many.map((entry) => entry.join(' ')).sort());
  });

  it('never goes on with its own token for a user', async () => {
    await call(checked, '/charges');
    calls = [];
    await call(checked, '/charges', await signIn());
    await call(checked, '/charges');
    expect(calls.map(({ token }) => token!.sub)).toEqual(['alice', 'billing-service']);
  });

  it('answers 502 and no detail when the issuer refuses the exchange', async () => {
    isRefusing = true;
    expect(await call(checked, '/charges', await signIn())).toEqual({ status: 502, body: { status: 502, title: 'Bad Gateway' } });
  });

  it('leaves the routes of a service without a check open', async () => {
    const answer = await fetch(`${open.base}/charges`, { method: 'POST' });
    expect(answer.status).toBe(200);
    expect(answer.headers.get('set-cookie')).toBeNull();
  });

  it('writes no token to its log', () => {
    for (const app of [checked, open]) expect(readLog(app)).not.toContain('eyJ');
  });

  it('does not start without the variables, and names what is missing', () => {
    for (const [name, value] of [['AUTH_TOKEN_URL', ''], ['AUTH_CLIENT_SECRET', ''], ['ORDERS_URL', undefined], ['ORDERS_URL', '']] as const) {
      const env = { AUTH_TOKEN_URL: 'http://localhost:9/token', AUTH_CLIENT_SECRET: 's', ORDERS_URL: 'http://localhost:9', CATALOG_URL: 'http://localhost:9', [name]: value };
      const started = runApp(open.folder, env);
      expect(started.code).not.toBe(0);
      expect(started.text).toContain(value === '' && name === 'ORDERS_URL' ? 'spring.http.serviceclient.orders.base-url is empty' : name);
    }
  }, 120_000);
});
