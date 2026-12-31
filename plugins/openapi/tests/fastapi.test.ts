import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findPython, runRuff } from '@genara/fastapi/tests/python';
import { type Issuer, startIssuer } from '@genara/nestjs/tests/access-cases';
import { buildDocumentSpec } from './document-fixture';
import { CATALOG_ROUTES, DOCUMENT_PATHS, findErrors, listLeaks, listRoutes, ORDERS_ROUTES, ORDERS_TYPES, readDocument, readTypes, REFUSED_TOKENS } from './document-cases';
import { findFreePort } from './free-port';
import { awaitApp, type RunningApp, writeApp } from './nest-app';
import { FASTAPI, OPENAPI, render } from './stack';

const root = mkdtempSync(join(tmpdir(), 'openapi-fastapi-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the document of a running FastAPI app', () => {
  const python = findPython(['fastapi[standard]>=0.166,<1', 'pyjwt[crypto]>=2.14,<3'], ['fastapi', 'uvicorn', 'jwt', 'cryptography']);
  let issuer: Issuer;
  let orders: RunningApp;
  let catalog: RunningApp;

  const start = async (name: string, env: Record<string, string>): Promise<RunningApp> => {
    const port = await findFreePort();
    const app = Bun.spawn([...python, '-m', 'app.main'], { cwd: join(root, name), env: { ...process.env, ...env, PORT: String(port) }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    return awaitApp(app, `http://localhost:${port}`);
  };

  beforeAll(async () => {
    const { store } = await render([...FASTAPI, OPENAPI], buildDocumentSpec());
    for (const name of ['orders', 'catalog']) writeApp(store, name, join(root, name));
    issuer = await startIssuer();
    [orders, catalog] = await Promise.all([start('orders', issuer.env), start('catalog', {})]);
  }, 120_000);
  afterAll(async () => {
    issuer?.stop();
    await Promise.all([orders?.stop(), catalog?.stop()]);
  });

  it.each(REFUSED_TOKENS)('stays closed: %s', async (name) => {
    expect(await listLeaks(orders.base, DOCUMENT_PATHS, issuer.tokens[name])).toEqual([]);
    expect((await readDocument(orders.base, issuer.tokens[name])).status).toBe(401);
  });

  it('holds the routes, types, enums and rules of the model for any signed-in caller', async () => {
    // The same search finds the document where it is meant to be, so it would find a leak.
    expect(await listLeaks(orders.base, DOCUMENT_PATHS, issuer.tokens.user)).toEqual(expect.arrayContaining(['/docs-json']));
    const document = (await readDocument(orders.base, issuer.tokens.user)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual(ORDERS_ROUTES);
    expect(readTypes(document)).toEqual(ORDERS_TYPES);
    expect(Object.values(document.components.securitySchemes!)).toMatchObject([{ type: 'http', scheme: 'bearer' }]);
  });

  it('has a page that loads the document from beside itself', async () => {
    for (const { base } of [orders, catalog]) {
      const page = await fetch(`${base}/docs`);
      expect(page.status).toBe(200);
      expect(await page.text()).toMatch(/url: '\/?docs-json'/);
    }
  });

  it('is open in an app that checks nobody', async () => {
    const document = (await readDocument(catalog.base, undefined)).document!;
    expect(await findErrors(document)).toBeUndefined();
    expect(listRoutes(document)).toEqual(CATALOG_ROUTES);
    expect(document.components.securitySchemes).toBeUndefined();
  });

  it('is clean under ruff', () => {
    for (const file of ['orders/app/main.py', 'orders/app/document.py', 'catalog/app/main.py']) expect(`${file} ${runRuff(join(root, file))}`).toBe(`${file} clean`);
  }, 60_000);
});
