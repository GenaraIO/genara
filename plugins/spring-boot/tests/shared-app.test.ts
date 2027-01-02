import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { type PluginManifestV2, parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, buildSharedAppSpec, runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type App, CLEANUP_MS, hasImage, readLog, startApp, stopApp } from './running-app';

const SOURCES = 'services/shop/src/main/java/app/shop';

function buildStack(): StackInput {
  const parsed = parseManifestV2(manifestJson);
  const specData = buildSharedAppSpec();
  return { plugins: [{ manifest: (parsed as { manifest: PluginManifestV2 }).manifest, module }], services: Object.keys(specData.services).map((id) => ({ id })), spec: stubSpec(), specData };
}

async function render(): Promise<MemoryStore> {
  const store = new MemoryStore();
  expect((await runStack(store, buildStack())).errors).toEqual([]);
  return store;
}

describe('the services of a workload in one Spring Boot app', () => {
  it('have a controller and a class of functions each, and mailer keeps its own app', async () => {
    const store = await render();
    const classes = store.list().filter((path) => /\/(web|service)\/\w+\.java$/.test(path));
    expect(classes).toEqual([
      'services/mailer/src/main/java/app/mailer/web/MailerController.java',
      `${SOURCES}/service/BillingService.java`,
      `${SOURCES}/service/CatalogService.java`,
      `${SOURCES}/web/BillingController.java`,
      `${SOURCES}/web/CatalogController.java`,
      `${SOURCES}/web/OrdersController.java`,
    ]);
    await assertDeterministic(buildStack());
  });

  it('call each other, and the endpoint only the app calls has no mapping', async () => {
    const store = await render();
    const orders = store.read(`${SOURCES}/web/OrdersController.java`)!;
    expect(orders).toContain('    billingController.charge(body);\n    billingService.reserve(body);\n    catalogService.catalogReserve(body);\n');
    expect(orders).toContain('@Lazy BillingController billingController');
    expect(orders).not.toContain('import app.shop.web.');
    expect(store.read(`${SOURCES}/web/BillingController.java`)).toContain('  /** Only this app calls it, so it has no route. */\n  public Charge charge(Order body) {\n');
  });
});

describe.skipIf(!hasImage)('a Spring Boot app of three services, running', () => {
  let app: App;

  beforeAll(async () => {
    // The values a person returns; without mailer the call to it goes.
    const fill = (_path: string, source: string): string =>
      source
        .replace('    mailerClient.send(body);\n    return null;\n', '    System.out.println("GOT charge " + body.id());\n    return new Charge(body.total());\n')
        .replace('catalogReserve(Order input) {\n', 'catalogReserve(Order input) {\n    System.out.println("GOT reserve " + input.id());\n');
    app = await startApp(await render(), 'services/shop', { CURRENCY: 'EUR', MAILER_URL: 'http://localhost:9' }, fill);
  }, 600_000);

  afterAll(() => stopApp(app), CLEANUP_MS);

  it('answers for every service, and at no address for the endpoint only the app calls', async () => {
    const answers = await Promise.all(['/orders', '/orders/1', '/billing/invoices', '/catalog/items/1', '/invoices'].map(async (path) => (await fetch(`${app.base}${path}`)).status));
    expect(answers).toEqual([200, 200, 200, 200, 404]);
    const order = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"id":"o1","total":3}' };
    expect((await fetch(`${app.base}/billing/charges`, order)).status).toBe(404);
    expect((await fetch(`${app.base}/orders`, order)).status).toBe(200);
    expect(readLog(app).split('\n').filter((line) => line.startsWith('GOT '))).toEqual(['GOT charge o1', 'GOT reserve o1']);
  });
});
