import { expect, it } from 'bun:test';
import { join } from 'node:path';
import type { PluginContext } from '@genara-io/plugin-sdk';
import { buildClientSpec, removeByFunction } from '@genara/nestjs/tests/client-fixture';
import { type Cluster, SPACE } from './caller-cases';
import { findFreePort } from './free-port';
import { Authority, callApp } from './running-app';

type Call = { route: string; certificate: string; serial: string; hasToken: boolean; user?: string; service?: string };

/** Only the function `nightly` removes shipments: the service called has to see the app alone there, also in a request of alice. */
export const buildCallingSpec = (): PluginContext['specData'] => buildClientSpec(removeByFunction);

/** `Billing Service` without its route for signed-in callers: it checks nobody. */
export const buildOpenSpec = (): PluginContext['specData'] =>
  buildClientSpec((spec) => void (spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id !== 'pay'))));

/** The service `orders` as the apps under test call it. */
export class Callee {
  readonly #cluster: Cluster;
  readonly #log: string;
  #port = 0;
  #server: Bun.Subprocess | undefined;

  constructor(cluster: Cluster) {
    this.#cluster = cluster;
    this.#log = join(cluster.authority.folder, 'callee.log');
  }

  /** Listens with the certificate in `folder`, always on the same port. */
  async start(folder = this.#cluster.find('orders')): Promise<void> {
    await this.stop();
    if (this.#port === 0) this.#port = await findFreePort();
    this.#server = Bun.spawn(['node', join(import.meta.dir, 'callee.mjs'), folder, String(this.#port), join(this.#cluster.authority.folder, 'ca.pem')], { stdout: Bun.file(this.#log), stderr: 'inherit' });
    for (let i = 0; i < 100 && !(await Bun.file(this.#log).text().catch(() => '')).includes('ready'); i++) await Bun.sleep(50);
  }

  /** The variables of `Billing Service`. */
  buildEnv = (host = 'localhost'): Record<string, string> => ({ ORDERS_URL: `https://${host}:${this.#port}`, CATALOG_URL: `https://${host}:9` });

  readCalls = async (): Promise<Call[]> => (await Bun.file(this.#log).text()).split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Call);

  async stop(): Promise<void> {
    this.#server?.kill();
    await this.#server?.exited;
  }
}

/** The app under test, whose `POST /payments` gets one shipment and removes another, and whose public `POST /charges` gets one. */
export type Caller = { base: string; cluster: Cluster; callee: Callee; renew(): void };

/**
 * What an app that checks its callers shows to the service it calls. `publicToken` is what it does with the token of a user
 * on a public route: some frameworks look at none there.
 */
export function testCalls(find: () => Caller, publicToken: 'exchanged' | 'ignored'): void {
  /** One request to the app, and what it caused. */
  const send = async (path: string, options: { certificate?: string; token?: Record<string, unknown> } = {}) => {
    const { base, cluster, callee } = find();
    const token = options.token && (await cluster.sign('billing-service', options.token));
    const before = [await callee.readCalls(), await cluster.readGrants()] as const;
    const { status } = await callApp(`${base}${path}`, cluster.authority, { method: 'POST', folder: options.certificate && cluster.find(options.certificate), token });
    const calls = (await callee.readCalls()).slice(before[0].length).map(({ route, certificate, hasToken, user, service }) => ({ route, certificate, hasToken, ...(user === undefined ? {} : { user, service }) }));
    return { status, calls: calls.sort((left, right) => (left.route < right.route ? -1 : 1)), grants: (await cluster.readGrants()).slice(before[1].length) };
  };
  const ALONE = { certificate: 'billing-service', hasToken: false };
  const FOR_ALICE = { ...ALONE, hasToken: true, user: 'alice', service: `${SPACE}billing-service` };
  const GRANT = { actor: `${SPACE}billing-service`, client: 'billing-service', grant: 'token-exchange', audience: 'orders', hasSecret: false };

  it('calls in the name of the user, with one token for the request and no secret at the issuer, and as itself what only a function calls', async () => {
    for (const options of [{ token: { sub: 'alice' } }, { certificate: 'edge-proxy', token: { sub: 'alice', act: { sub: `${SPACE}edge-proxy` } } }, { certificate: 'catalog', token: { sub: 'alice', act: { sub: `${SPACE}catalog` } } }]) {
      expect(await send('/payments', options)).toEqual({ status: 200, calls: [{ route: 'DELETE /shipments/1', ...ALONE }, { route: 'GET /shipments/one', ...FOR_ALICE }], grants: [GRANT] });
    }
  });

  it('calls with its certificate alone where there is no user', async () => {
    const calls = [{ route: 'DELETE /shipments/1', ...ALONE }, { route: 'GET /shipments/one', ...ALONE }];
    expect(await send('/payments', { certificate: 'catalog' })).toEqual({ status: 200, calls, grants: [] });
    expect(await send('/payments', { certificate: 'catalog', token: { sub: 'catalog', client_id: 'catalog' } })).toEqual({ status: 200, calls, grants: [] });
    expect(await send('/charges')).toEqual({ status: 200, calls: [{ route: 'GET /shipments/own', ...ALONE }], grants: [] });
  });

  it('hands no token on from a public route that is bound to another certificate', async () => {
    const own = await send('/charges', { token: { sub: 'alice' } });
    expect(own).toEqual({ status: 200, ...(publicToken === 'exchanged' ? { calls: [{ route: 'GET /shipments/own', ...FOR_ALICE }], grants: [GRANT] } : { calls: [{ route: 'GET /shipments/own', ...ALONE }], grants: [] }) });
    for (const certificate of [undefined, 'orders']) {
      const stolen = await send('/charges', { certificate, token: { sub: 'alice', act: { sub: `${SPACE}catalog` } } });
      expect(stolen.grants).toEqual([]);
      expect(stolen.calls.filter(({ user }) => user !== undefined)).toEqual([]);
    }
  });

  testRenewal(find);
}

/** What holds in every app that calls others; the last test leaves the callee behind with a certificate nobody trusts. */
export function testRenewal(find: () => Caller): void {
  it('calls with a renewed certificate, and nobody whose certificate SPIRE did not sign', async () => {
    const { base, cluster, callee, renew } = find();
    const charge = async () => (await callApp(`${base}/charges`, cluster.authority, { method: 'POST' })).status;
    const readSerial = async () => (await charge(), (await callee.readCalls()).at(-1)!);
    const first = await readSerial();
    expect(first.certificate).toBe('billing-service');
    renew();
    let next = first;
    for (let i = 0; i < 100 && next.serial === first.serial; i++) {
      await Bun.sleep(100);
      next = await readSerial();
    }
    expect(next.certificate).toBe('billing-service');
    expect(next.serial).not.toBe(first.serial);

    expect(await charge()).toBe(200);
    const stranger = new Authority();
    try {
      await callee.start(stranger.issue('orders', [`URI:${SPACE}orders`, 'DNS:localhost', 'DNS:host.docker.internal']));
      expect(await charge()).toBe(502);
    } finally {
      stranger.remove();
    }
  }, 40_000);
}
