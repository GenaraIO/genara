import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { workloadsOf } from '@genara-io/plugin-testing';
import { buildAccessSpec } from '@genara/nestjs/tests/access-fixture';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import { CALLERS, Cluster, nameCase, nameStatuses } from './caller-cases';
import { type RunningApp, startApp } from './running-app';
import { DEPLOYMENT, NEST, NEXT, readLog, render, SPIRE } from './stack';

describe('genara/spire in a NestJS app, with the cases of the other frameworks', () => {
  const cluster = new Cluster();
  let orders: RunningApp;

  beforeAll(async () => {
    await cluster.start();
    const store = await render([NEST, ...DEPLOYMENT, SPIRE], buildAccessSpec());
    orders = await startApp(store, 'orders', { ...cluster.env, SPIFFE_CERT_DIR: cluster.find('orders') }, {});
  }, 60_000);

  afterAll(async () => {
    await orders?.stop();
    cluster.stop();
  });

  it.each(CALLERS.map(([certificate, token, statuses]) => ({ name: nameCase(certificate, token), certificate, token, statuses })))('$name', async ({ certificate, token, statuses }) => {
    expect(await cluster.readStatuses(orders.base, certificate, token)).toEqual(nameStatuses(statuses));
  });
});

describe('genara/spire beside genara/nextjs', () => {
  const buildSpec = () => ({ ...buildClientSpec(), workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'billing'] }]) }) as never;

  it('leaves the server of Next.js as it is, and shows the certificate in the calls it makes', async () => {
    const store = await render([NEST, NEXT, ...DEPLOYMENT, SPIRE], buildSpec());
    expect(store.read('services/shop/src/main.ts')).not.toContain('httpsOptions');
    expect(store.read('services/shop/src/access-control/access-control.module.ts')).toContain('TokenProvider');
    expect(store.list().filter((path) => path.startsWith('services/shop/src/spire/')).map((path) => path.split('/').pop()!).sort()).toEqual(['identity.ts', 'spire-fetch.ts']);
    expect(store.read('services/shop/src/service-clients/call-service.ts')).toContain('await fetchService(');
    expect(store.read('services/shop/README.md')).toContain('Next.js serves the app');
    expect(store.read('deployment-config/app/values-edge.yaml')).toContain('  mtlsBackends: [catalog]\n');
    expect(store.read('deployment-config/compose/docker-compose.yaml')!.match(/^ {6}SPIFFE_MTLS: "off"$/gm)).toHaveLength(2);
    expect(await readLog([NEST, NEXT, SPIRE], buildSpec())).toContain('warn: shop: served by Next.js');
  });

  it('says which apps it does not know', async () => {
    expect(await readLog([SPIRE])).toContain('warn: ');
  });
});
