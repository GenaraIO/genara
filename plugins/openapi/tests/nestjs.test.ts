import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { workloadsOf } from '@genara-io/plugin-testing';
import { type Issuer, startIssuer } from '@genara/nestjs/tests/access-cases';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import { buildDocumentSpec } from './document-fixture';
import { CATALOG_ROUTES, DOCUMENT_PATHS, findErrors, listLeaks, listRoutes, ORDERS_ROUTES, ORDERS_TYPES, readDocument, readTypes, REFUSED_TOKENS } from './document-cases';
import { type RunningApp, startNestApp } from './nest-app';
import { NEST, OPENAPI, render, SWAGGER } from './stack';

const readFiles = async (plugin: typeof OPENAPI): Promise<Map<string, string>> => {
  const { store } = await render([...NEST, plugin], buildDocumentSpec());
  return new Map(store.list().filter((path) => path.startsWith('services/')).map((path) => [path, store.read(path)!]));
};

describe('genara/openapi in place of genara/swagger', () => {
  it('changes two files of an app: the setup loses the option of the page, the build reads the types', async () => {
    const [before, after] = [await readFiles(SWAGGER), await readFiles(OPENAPI)];
    expect([...after.keys()]).toEqual([...before.keys()]);
    const changed = [...after].filter(([path, text]) => before.get(path) !== text).map(([path]) => path);
    expect(changed).toEqual(['Billing Service', 'catalog', 'orders'].flatMap((name) => [`services/${name}/nest-cli.json`, `services/${name}/src/swagger.ts`]));

    // Without comments, blank lines and the option, the setup is the same.
    const strip = (text: string): string => text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('//') && line !== 'ui: true,').join('');
    for (const name of ['Billing Service', 'catalog', 'orders']) {
      const path = `services/${name}/src/swagger.ts`;
      expect(strip(after.get(path)!)).toBe(strip(before.get(path)!).replace('config), {});', 'config));'));
      const cli = JSON.parse(after.get(`services/${name}/nest-cli.json`)!) as { compilerOptions: { plugins?: string[] } };
      expect(cli.compilerOptions.plugins).toEqual(['@nestjs/swagger']);
      delete cli.compilerOptions.plugins;
      expect(cli).toEqual(JSON.parse(before.get(`services/${name}/nest-cli.json`)!));
    }
  });
});

describe('genara/openapi in NestJS apps', () => {
  it('names the types that are no class, which NestJS cannot show', async () => {
    const spec = buildDocumentSpec();
    spec.dataTypes['dt-line']!.declarationStyle = 'interface';
    const { log } = await render([...NEST, OPENAPI], spec);
    expect(log.filter((line) => line.includes('API document'))).toEqual(['warn: orders: the API document lacks the fields of order-line, since NestJS reads them off classes only; the style of genara/class-validator writes classes']);
  });

  it('says nothing of the types an app only has in its calls to other services', async () => {
    const { store, log } = await render([...NEST, OPENAPI], buildClientSpec());
    expect(store.read('services/Billing Service/src/dto/shipment.dto.ts')).toContain('export interface Shipment');
    expect(log.filter((line) => line.includes('API document'))).toEqual([]);
  });

  it('shows the name of the model where the class has its own', async () => {
    const spec = buildDocumentSpec();
    const field = Object.values(spec.fields).find(({ parentDataTypeId }) => parentDataTypeId === 'dt-line')!;
    field.name = 'constructor';
    const { store } = await render([...NEST, OPENAPI], spec);
    expect(store.read('services/orders/src/swagger.ts')).toContain('.replace(/"(constructor)_"/g, \'"$1"\')');
    expect(store.read('services/catalog/src/swagger.ts')).toContain('() => SwaggerModule.createDocument(app, config)');
  });

  it('gives the services of a workload one document', async () => {
    const spec = buildDocumentSpec();
    spec.workloads = workloadsOf([{ name: 'shop', serviceIds: ['orders', 'catalog'] }]);
    const { store } = await render([...NEST, OPENAPI], spec);
    expect(store.list().filter((path) => path.endsWith('/swagger.ts'))).toEqual(['services/Billing Service/src/swagger.ts', 'services/shop/src/swagger.ts']);
    expect(store.read('services/shop/src/swagger.ts')).toContain('.setTitle("shop")');
  });
});

describe('the document of a running NestJS app', () => {
  // The checks of the app itself are controllers too, so NestJS shows them beside the routes of the model.
  const HEALTH = ['GET /health: HealthController_live', 'GET /ready: HealthController_ready'];
  const PATHS = [...DOCUMENT_PATHS, '/docs-yaml', '/DOCS-YAML', '//docs-yaml', '/docs/swagger-ui-init.js', '/docs//swagger-ui-init.js', '/DOCS/swagger-ui-init.js'];
  let issuer: Issuer;
  let orders: RunningApp;
  let catalog: RunningApp;

  beforeAll(async () => {
    const { store } = await render([...NEST, OPENAPI], buildDocumentSpec());
    issuer = await startIssuer();
    orders = await startNestApp(store, 'orders', issuer.env);
    catalog = await startNestApp(store, 'catalog', {});
  }, 180_000);
  afterAll(async () => {
    issuer?.stop();
    await Promise.all([orders?.stop(), catalog?.stop()]);
  });

  it.each(REFUSED_TOKENS)('stays closed: %s', async (name) => {
    expect(await listLeaks(orders.base, PATHS, issuer.tokens[name])).toEqual([]);
    expect((await readDocument(orders.base, issuer.tokens[name])).status).toBe(401);
  });

  it('holds the routes, types, enums and rules of the model for any signed-in caller', async () => {
    // The same search finds the document where it is meant to be, so it would find a leak.
    expect(await listLeaks(orders.base, PATHS, issuer.tokens.user)).toEqual(expect.arrayContaining(['/docs-json', '/docs-yaml', '/docs/swagger-ui-init.js', '//docs-json']));
    const document = (await readDocument(orders.base, issuer.tokens.user)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual([...ORDERS_ROUTES, ...HEALTH].sort());
    expect(readTypes(document)).toEqual(ORDERS_TYPES);
    expect(Object.values(document.components.securitySchemes!)).toMatchObject([{ type: 'http', scheme: 'bearer' }]);
    expect((await fetch(`${orders.base}/docs-yaml`, { headers: { authorization: `Bearer ${issuer.tokens.user}` } })).status).toBe(200);
  });

  it('is open in an app that checks nobody, with its page', async () => {
    const document = (await readDocument(catalog.base, undefined)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual([...CATALOG_ROUTES, ...HEALTH].sort());
    expect(document.components.securitySchemes).toBeUndefined();
    expect(await (await fetch(`${catalog.base}/docs`)).text()).toContain('swagger-ui');
  });
});
