import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import { fn } from '@genara-io/plugin-testing';
import { DEPLOYMENT, NEST, render, SPIRE } from './stack';
import { findFreePort } from './free-port';
import { Authority, callApp, type RunningApp, startApp } from './running-app';

const ISSUER = 'https://id.example.com';
const SPACE = 'spiffe://example.org/ns/shop/sa/';

const SHIPMENTS = `import { AuthenticationContext } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import type { Caller } from '../access-control/token.provider';

@Injectable()
export class ShipmentsService {
  constructor(private readonly authentication: AuthenticationContext<Caller>) {}
  listShipments() { return []; }
  createShipment() {}
  getShipment({ id }: { id: string }) {
    const { service, isDelegated, id: caller } = this.authentication.user!;
    return { orderId: [id, caller, service, isDelegated].join(' '), sentAt: new Date(0) };
  }
  removeShipment({ id }: { id: string }) {
    if (this.getShipment({ id }).orderId !== '1 billing billing false') throw new Error('not the app itself');
  }
}
`;
const PAYMENTS = `import { Injectable } from '@nestjs/common';
import { OrdersClient } from '../service-clients/orders.client';

@Injectable()
export class PaymentsService {
  constructor(private readonly orders: OrdersClient) {}
  async pay() {
    const [one, removed] = await Promise.all([this.orders.getShipment({ id: 'one' }), this.orders.removeShipment({ id: '1' })]);
    return { one: one.orderId, removed: removed === undefined };
  }
}
`;
const CHARGES = `import { Injectable } from '@nestjs/common';
import { OrdersClient } from '../service-clients/orders.client';

@Injectable()
export class ChargesService {
  constructor(private readonly orders: OrdersClient) {}
  charge() { return this.orders.getShipment({ id: 'own' }); }
}
`;

describe('genara/spire in running apps', () => {
  const authority = new Authority();
  const folders: Record<string, string> = {};
  let issuer: ReturnType<typeof Bun.spawn>;
  let issuerUrl: string;
  let issuerLog: string;
  let store: MemoryStore;
  let orders: RunningApp;
  let billing: RunningApp;

  const sign = async (audience: string, claims: Record<string, unknown>): Promise<string> => {
    const script = `const { request } = require('node:https'); const { readFileSync } = require('node:fs'); const [, folder, url, body] = process.argv; const read = (file) => readFileSync(folder + '/' + file);
request(url, { method: 'POST', cert: read('fullchain.pem'), key: read('privkey.pem'), ca: read('bundle.pem') }, (answer) => answer.pipe(process.stdout)).end(body);`;
    const child = Bun.spawn(['node', '-e', script, folders['edge-proxy']!, `${issuerUrl}/sign`, JSON.stringify({ audience, claims })], { stdout: 'pipe' });
    return ((await new Response(child.stdout).json()) as { token: string }).token;
  };
  const readGrants = async () => (await Bun.file(issuerLog).text()).split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>);

  beforeAll(async () => {
    for (const name of ['issuer', 'orders', 'billing', 'catalog', 'edge-proxy']) folders[name] = authority.issue(name, [`URI:${SPACE}${name}`, 'DNS:localhost']);
    folders['elsewhere'] = authority.issue('elsewhere', ['URI:spiffe://example.org/ns/other/sa/billing']);
    folders['two-names'] = authority.issue('two-names', [`URI:${SPACE}billing`, `URI:${SPACE}orders`]);

    const port = await findFreePort();
    issuerUrl = `https://localhost:${port}`;
    issuerLog = join(authority.folder, 'issuer.log');
    issuer = Bun.spawn(['node', join(import.meta.dir, 'issuer.mjs'), folders['issuer']!, String(port), ISSUER, 'edge-proxy'], { stdout: Bun.file(issuerLog), stderr: 'inherit' });
    for (let i = 0; i < 100 && !(await Bun.file(issuerLog).text().catch(() => '')).includes('ready'); i++) await Bun.sleep(50);

    store = await render([NEST, ...DEPLOYMENT, SPIRE], buildClientSpec((spec) => {
      spec.services['billing']!.name = 'billing';
      // Only `nightly` removes shipments: orders has to see the app alone, also in a request of alice.
      for (const { from, to } of Object.values(spec.connections)) if (to.id === 'removeShipment') Object.assign(from, fn('nightly'));
    }));
    const auth = { AUTH_ISSUER: ISSUER, AUTH_JWKS_URL: `${issuerUrl}/jwks`, AUTH_TOKEN_URL: `${issuerUrl}/token` };
    const quick = (app: string) => ({ 'src/spire/spire.module.ts': store.read(`services/${app}/src/spire/spire.module.ts`)!.replace('30_000', '100') });
    orders = await startApp(store, 'orders', { ...auth, SPIFFE_CERT_DIR: folders['orders']! }, { ...quick('orders'), 'src/shipments/shipments.service.ts': SHIPMENTS });
    billing = await startApp(
      store,
      'billing',
      { ...auth, SPIFFE_CERT_DIR: folders['billing']!, ORDERS_URL: orders.base, CATALOG_URL: 'https://localhost:9' },
      { ...quick('billing'), 'src/payments/payments.service.ts': PAYMENTS, 'src/charges/charges.service.ts': CHARGES },
    );
  }, 60_000);

  afterAll(async () => {
    await billing?.stop();
    await orders?.stop();
    issuer?.kill();
    authority.remove();
  });

  it('calls in the name of the user, without a secret at the issuer', async () => {
    const token = await sign('billing', { sub: 'alice', act: { sub: `${SPACE}edge-proxy` } });
    const { status, body } = await callApp(`${billing.base}/payments`, authority, { method: 'POST', folder: folders['edge-proxy'], token });
    expect({ status, body }).toEqual({ status: 201, body: { one: 'one alice billing true', removed: true } });
    expect(await readGrants()).toEqual([{ actor: `${SPACE}billing`, client: 'billing', grant: 'token-exchange', audience: 'orders', hasSecret: false }]);
  });

  it('calls in its own name from a public route, with the certificate alone', async () => {
    const before = (await readGrants()).length;
    const { status, body } = await callApp(`${billing.base}/charges`, authority, { method: 'POST' });
    expect({ status, name: body.orderId }).toEqual({ status: 201, name: 'own billing billing false' });
    expect(await readGrants()).toHaveLength(before);
  });

  it('lets no one in who does not prove to be the calling service', async () => {
    const url = `${orders.base}/shipments/1`;
    const status = async (folder?: string, token?: string) => (await callApp(url, authority, { folder: folder && folders[folder], token })).status;
    expect({
      nobody: await status(),
      billing: await status('billing'),
      catalog: await status('catalog'),
      frontDoor: await status('edge-proxy'),
      elsewhere: await status('elsewhere'),
      twoNames: await status('two-names'),
    }).toEqual({ nobody: 401, billing: 200, catalog: 403, frontDoor: 401, elsewhere: 401, twoNames: 401 });

    const delegated = await sign('orders', { sub: 'alice', act: { sub: `${SPACE}billing` } });
    const named = await sign('orders', { sub: 'billing', client_id: 'billing' });
    for (const token of [delegated, named]) {
      expect(await status('billing', token)).toBe(200);
      for (const thief of [undefined, 'catalog', 'edge-proxy', 'elsewhere', 'two-names']) expect({ thief, status: await status(thief, token) }).toEqual({ thief, status: 401 });
    }
  }, 30_000);

  it('knows no certificate of another authority', async () => {
    const stranger = new Authority();
    try {
      const folder = stranger.issue('billing', [`URI:${SPACE}billing`]);
      expect((await callApp(`${orders.base}/shipments/1`, authority, { folder })).status).toBe(401);
    } finally {
      stranger.remove();
    }
  });

  it('counts a call through the front door as one of the user, with the roles', async () => {
    const url = `${orders.base}/orders/1`;
    const act = { sub: `${SPACE}edge-proxy` };
    const admin = await sign('orders', { sub: 'alice', roles: ['admin'], act });
    const folder = folders['edge-proxy'];
    expect((await callApp(url, authority, { method: 'DELETE', folder, token: admin })).status).toBe(200);
    expect((await callApp(url, authority, { method: 'DELETE', folder, token: await sign('orders', { sub: 'bob', act }) })).status).toBe(403);
    expect((await callApp(url, authority, { method: 'DELETE', folder: folders['billing'], token: admin })).status).toBe(401);
  });

  it('takes a renewed certificate over, as a server and as a caller', async () => {
    const url = `${orders.base}/health`;
    const { serial } = await callApp(url, authority);
    for (const name of ['orders', 'billing']) authority.issue(name, [`URI:${SPACE}${name}`, 'DNS:localhost']);
    let renewed = serial;
    for (let i = 0; i < 40 && renewed === serial; i++) {
      await Bun.sleep(100);
      renewed = (await callApp(url, authority)).serial;
    }
    expect(renewed).not.toBe(serial);
    const charge = async () => (await callApp(`${billing.base}/charges`, authority, { method: 'POST' })).status;
    expect(await charge()).toBe(201);
    // Two names are none: the refusal shows that the next call came with this certificate.
    authority.issue('billing', [`URI:${SPACE}billing`, `URI:${SPACE}orders`, 'DNS:localhost']);
    expect(await charge()).toBe(502);
    authority.issue('billing', [`URI:${SPACE}billing`, 'DNS:localhost']);
    expect(await charge()).toBe(201);
  }, 20_000);

  it('still knows the caller on a resumed TLS session', async () => {
    const script = `const { Agent, request } = require('node:https'); const { readFileSync } = require('node:fs'); const [, folder, url] = process.argv; const read = (file) => readFileSync(folder + '/' + file);
const agent = new Agent({ cert: read('fullchain.pem'), key: read('privkey.pem'), ca: read('bundle.pem') });
const call = () => new Promise((done) => request(url, { agent }, (answer) => { const isReused = answer.socket.isSessionReused(); answer.resume().on('end', () => setTimeout(done, 50, [answer.statusCode, isReused])); }).end());
call().then(async (first) => console.log(JSON.stringify([first, await call()])));`;
    const child = Bun.spawn(['node', '-e', script, folders['billing']!, `${orders.base}/shipments/1`], { stdout: 'pipe' });
    expect(await new Response(child.stdout).json()).toEqual([[200, false], [200, true]]);
  });

  it('ends a call that takes too long, and the log says which route got no answer and why', async () => {
    // Starts its answer and never ends it; a line per connection that the caller closed.
    const script = `const { createServer } = require('node:https'); const { readFileSync } = require('node:fs'); const [, folder] = process.argv; const read = (file) => readFileSync(folder + '/' + file);
const server = createServer({ cert: read('fullchain.pem'), key: read('privkey.pem') }, (request, response) => { request.socket.once('close', () => console.log('closed ' + request.url)); response.writeHead(200, { 'content-type': 'application/json' }).write('{'); });
server.listen(0, () => console.log('port ' + server.address().port));`;
    const log = join(authority.folder, 'silent.log');
    const readSilent = () => Bun.file(log).text().catch(() => '');
    const silent = Bun.spawn(['node', '-e', script, folders['orders']!], { stdout: Bun.file(log) });
    let port: string | undefined;
    // The line with the port, digits only.
    for (let i = 0; i < 100 && port === undefined; i++) port = (await Bun.sleep(50), /^port (\d+)$/m.exec(await readSilent())?.[1]);
    const calls = `import { Injectable } from '@nestjs/common';
import { CatalogClient } from '../service-clients/catalog.client';
import { OrdersClient } from '../service-clients/orders.client';

@Injectable()
export class ChargesService {
  constructor(private readonly orders: OrdersClient, private readonly catalog: CatalogClient) {}
  async charge() {
    const read = (call: Promise<unknown>) => call.catch((error) => [error.getStatus(), error.cause.name]);
    const abortSoon = () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 500);
      return controller.signal;
    };
    return {
      late: await read(this.orders.getShipment({ id: 'late' })),
      ended: await read(this.orders.getShipment({ id: 'ended' }, AbortSignal.timeout(500))),
      unwanted: await read(this.orders.getShipment({ id: 'unwanted' }, abortSoon())),
      stranger: await read(this.catalog.browse()),
    };
  }
}
`;
    const env = { AUTH_ISSUER: ISSUER, AUTH_JWKS_URL: `${issuerUrl}/jwks`, AUTH_TOKEN_URL: `${issuerUrl}/token`, SPIFFE_CERT_DIR: folders['billing']! };
    // The certificate of the other service is for the name localhost only.
    const hasty = await startApp(store, 'billing', { ...env, ORDERS_URL: `https://localhost:${port}`, ORDERS_TIMEOUT_MS: '1000', CATALOG_URL: `https://127.0.0.1:${port}` }, { 'src/charges/charges.service.ts': calls });
    try {
      const { body } = await callApp(`${hasty.base}/charges`, authority, { method: 'POST' });
      expect(body).toEqual({ late: [502, 'TimeoutError'], ended: [502, 'TimeoutError'], unwanted: [502, 'AbortError'], stranger: [502, 'Error'] });
      const lines = Bun.stripANSI(await hasty.readLog()).split('\n').filter((line) => line.includes('no answer'));
      expect(lines.map((line) => line.slice(line.indexOf('ServiceClients')))).toEqual([
        'ServiceClients] orders: no answer to GET /shipments/:id: TimeoutError',
        'ServiceClients] orders: no answer to GET /shipments/:id: TimeoutError',
        'ServiceClients] catalog: no answer to GET /browse: ERR_TLS_CERT_ALTNAME_INVALID',
      ]);
      expect((await readSilent()).split('\n').filter((line) => line.startsWith('closed')).sort()).toEqual(['closed /shipments/ended', 'closed /shipments/late', 'closed /shipments/unwanted']);
    } finally {
      await hasty.stop();
      silent.kill();
    }
    await expect(startApp(store, 'billing', { ...env, ORDERS_TIMEOUT_MS: 'soon' }, {})).rejects.toThrow('ORDERS_TIMEOUT_MS is "soon", not a whole number');
  }, 30_000);

  it('does not start without a certificate, and serves HTTP with SPIFFE_MTLS=off', async () => {
    const env = { AUTH_ISSUER: ISSUER, AUTH_JWKS_URL: 'http://localhost:9/jwks' };
    expect(startApp(store, 'catalog', { ...env, SPIFFE_CERT_DIR: '/nowhere' }, {})).rejects.toThrow('on a machine without SPIRE set SPIFFE_MTLS=off');
    const open = await startApp(store, 'catalog', { ...env, SPIFFE_MTLS: 'off' }, {});
    try {
      expect((await callApp(`${open.base}/health`, authority)).status).toBe(200);
    } finally {
      await open.stop();
    }
  }, 20_000);
});
