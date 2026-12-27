import { describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import type { PluginContext } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import { buildDocumentSpec } from './document-fixture';
import { buildStack, FASTAPI, NEST, OPENAPI, render, SPIRE, SPRING_BOOT, SWAGGER } from './stack';

type Spec = PluginContext['specData'];
const FRAMEWORKS = { NestJS: NEST, FastAPI: FASTAPI, 'Spring Boot': SPRING_BOOT };
const names = Object.keys(FRAMEWORKS) as (keyof typeof FRAMEWORKS)[];

const addEndpoint = (spec: Spec, serviceId: string, path: string): Spec => {
  spec.endpoints.extra = { ...spec.endpoints.browse!, id: 'extra', name: 'extra', serviceId, path };
  return spec;
};
const ownLog = (log: string[]): string[] => log.filter((line) => line.includes('API document'));
const readApp = (store: MemoryStore, name: string): Record<string, string> => Object.fromEntries(store.list().filter((path) => path.startsWith(`services/${name}/`)).map((path) => [path, store.read(path)!]));

describe('genara/openapi', () => {
  it.each(names)('%s: is deterministic (mandatory)', async (name) => {
    await assertDeterministic(buildStack([...FRAMEWORKS[name], OPENAPI], buildDocumentSpec()));
  });

  it.each(names)('%s: a second render changes nothing', async (name) => {
    const store = new MemoryStore();
    const stack = buildStack([...FRAMEWORKS[name], OPENAPI], buildDocumentSpec());
    await runStack(store, stack);
    const first = readApp(store, 'orders');
    expect((await runStack(store, stack)).errors).toEqual([]);
    expect(readApp(store, 'orders')).toEqual(first);
  });

  it.each(names)('%s: an app without the plugin has no trace of a document', async (name) => {
    const { store } = await render(FRAMEWORKS[name], buildDocumentSpec());
    for (const [path, text] of Object.entries(readApp(store, 'orders'))) expect(`${path} ${/docs-json|springdoc|setupSwagger/.test(text)}`).toBe(`${path} false`);
  });

  it.each(names)('%s: a service with a route at the address of the document keeps it, and the log says so', async (name) => {
    for (const path of ['/docs', '/docs-json']) {
      const spec = addEndpoint(buildDocumentSpec(), 'catalog', path);
      const [plain, { store, log }] = [await render(FRAMEWORKS[name], spec), await render([...FRAMEWORKS[name], OPENAPI], spec)];
      expect(readApp(store, 'catalog')).toEqual(readApp(plain.store, 'catalog'));
      expect(readApp(store, 'orders')).not.toEqual(readApp(plain.store, 'orders'));
      expect(ownLog(log)).toEqual([`warn: catalog: serves GET ${path} itself, so it gets no API document; move that route to another path`]);
    }
  });

  it.each(names)('%s: works beside genara/spire', async (name) => {
    const { store } = await render([...FRAMEWORKS[name], OPENAPI, SPIRE], buildDocumentSpec());
    const files = Object.values(readApp(store, 'orders')).join('\n');
    expect(files).toContain('SPIFFE_MTLS');
    expect(files).toMatch(/docs-json|setupSwagger/);
  });

  it('names the apps of a framework it does not know and goes on', async () => {
    const { log } = await render([OPENAPI], buildDocumentSpec());
    expect(ownLog(log)).toEqual(['warn: Billing Service, catalog, orders: not an app of genara/nestjs, genara/fastapi, genara/gin or genara/spring-boot, so it gets no API document']);
  });

  it('does not run beside genara/swagger', async () => {
    const result = await runStack(new MemoryStore(), buildStack([...NEST, SWAGGER, OPENAPI], buildDocumentSpec()));
    expect(JSON.stringify(result.errors)).toContain('genara/swagger');
  });

  it('writes only paths it declares', async () => {
    const globs = OPENAPI.manifest.ownedPaths.map((path) => new Bun.Glob(path));
    for (const name of names) {
      const [plain, { store }] = [await render(FRAMEWORKS[name], buildDocumentSpec()), await render([...FRAMEWORKS[name], OPENAPI], buildDocumentSpec())];
      const touched = store.list().filter((path) => path.startsWith('services/') && store.read(path) !== plain.store.read(path));
      expect(touched.filter((path) => !globs.some((glob) => glob.match(path)))).toEqual([]);
    }
  });
});
