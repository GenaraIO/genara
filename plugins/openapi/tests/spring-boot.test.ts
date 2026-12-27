import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { type Issuer, startIssuer } from '@genara/nestjs/tests/access-cases';
import { type App, CLEANUP_MS, hasImage, startApp, stopApp } from '@genara/spring-boot/tests/running-app';
import { buildDocumentSpec } from './document-fixture';
import { CATALOG_ROUTES, DOCUMENT_PATHS, findErrors, listLeaks, listRoutes, ORDERS_ROUTES, ORDERS_TYPES, readDocument, readTypes, REFUSED_TOKENS } from './document-cases';
import { OPENAPI, render, SPRING_BOOT } from './stack';

// The empty body of a handler that returns something: captures its head.
const EMPTY_HANDLER = /^( {2}public (?!void ).*\) \{\n)( {2}\})$/gm;
const fillHandlers = (path: string, source: string): string => (path.endsWith('Controller.java') ? source.replace(EMPTY_HANDLER, '$1    return null;\n$2') : source);

describe.skipIf(!hasImage)('the document of a running Spring Boot app', () => {
  const PATHS = [...DOCUMENT_PATHS, '/docs-json.yaml', '/DOCS-JSON.YAML', '//docs-json.yaml', '/docs-json/orders', '/docs-json/swagger-config', '/swagger-ui/index.html', '/swagger-ui/swagger-initializer.js'];
  let issuer: Issuer;
  let orders: App;
  let catalog: App;

  beforeAll(async () => {
    const { store } = await render([...SPRING_BOOT, OPENAPI], buildDocumentSpec());
    issuer = await startIssuer('host.docker.internal');
    orders = await startApp(store, 'services/orders', issuer.env, fillHandlers);
    catalog = await startApp(store, 'services/catalog', {}, fillHandlers);
  }, 900_000);
  afterAll(() => {
    issuer?.stop();
    stopApp(orders);
    stopApp(catalog);
  }, CLEANUP_MS);

  it.each(REFUSED_TOKENS)('stays closed: %s', async (name) => {
    expect(await listLeaks(orders.base, PATHS, issuer.tokens[name])).toEqual([]);
    expect((await readDocument(orders.base, issuer.tokens[name])).status).toBe(401);
  });

  it('holds the routes, types, enums and rules of the model for any signed-in caller', async () => {
    // The same search finds the document where it is meant to be, so it would find a leak.
    expect(await listLeaks(orders.base, PATHS, issuer.tokens.user)).toEqual(expect.arrayContaining(['/docs-json', '/docs-json.yaml']));
    const document = (await readDocument(orders.base, issuer.tokens.user)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual(ORDERS_ROUTES);
    // genara/spring-boot checks no length of a list, and the document says what the app checks.
    const { newOrder } = ORDERS_TYPES;
    expect(readTypes(document)).toEqual({ ...ORDERS_TYPES, newOrder: { ...newOrder, fields: { ...newOrder.fields, lines: {} } } });
    expect(Object.values(document.components.securitySchemes!)).toMatchObject([{ type: 'http', scheme: 'bearer' }]);
    expect((await fetch(`${orders.base}/docs-json.yaml`, { headers: { authorization: `Bearer ${issuer.tokens.user}` } })).status).toBe(200);
  });

  it('has a page', async () => {
    for (const { base } of [orders, catalog]) {
      const page = await fetch(`${base}/docs`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('swagger-ui');
    }
  });

  it('is open in an app that checks nobody', async () => {
    const document = (await readDocument(catalog.base, undefined)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual(CATALOG_ROUTES);
    expect(document.components.securitySchemes).toBeUndefined();
  });
});
