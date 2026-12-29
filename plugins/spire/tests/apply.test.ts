import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connectionsOf, ep, fn, workloadsOf } from '@genara-io/plugin-testing';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import { replaceTexts } from '../src/edit';
import { buildStack, DEPLOYMENT, HELM, NEST, readLog, render, SPIRE } from './stack';

const BILLING = 'services/Billing Service';

const buildDeployableSpec = () => buildClientSpec((spec) => void (spec.services['billing']!.name = 'billing'));

/** The chart through the real helm, with the values of the front door. */
function renderChart(store: MemoryStore): string {
  const root = mkdtempSync(join(tmpdir(), 'spire-chart-'));
  const chart = 'deployment-config/app/';
  try {
    for (const path of store.list().filter((each) => each.startsWith(chart))) {
      const target = join(root, path.slice(chart.length));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const run = Bun.spawnSync(['helm', 'template', 'app', root, '-f', join(root, 'values-edge.yaml'), '--set', 'trustDomain=example.org']);
    expect(run.stderr.toString()).toBe('');
    return run.stdout.toString();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/spire', () => {
  it('serves TLS in every app and leaves no client secret behind', async () => {
    const store = await render([NEST, SPIRE]);
    for (const app of [BILLING, 'services/orders', 'services/catalog']) {
      expect(store.read(`${app}/src/main.ts`)).toContain('NestFactory.create(AppModule, { httpsOptions: readServerOptions() })');
      expect(store.read(`${app}/src/app.module.ts`)).toMatch(/imports: \[.*SpireModule.*\]/);
      expect(store.read(`${app}/.env-example`)).toEndWith('\nSPIFFE_MTLS=off\n');
      expect(store.read(`${app}/README.md`)).toContain('\n## Identity\n');
    }
    expect(store.list().filter((path) => store.read(path)!.includes('AUTH_CLIENT_SECRET'))).toEqual([]);
    expect(store.list().filter((path) => /[^.\w]fetch\(`/.test(store.read(path)!))).toEqual([]);
  });

  it('asks for no secret, and for the token endpoint only where a token is exchanged', async () => {
    // The variables of the warning on `Billing Service`, up to the comma before `which`.
    const readMissing = async (plugins: Parameters<typeof readLog>[0], spec = buildClientSpec()) => /^warn: [^:]*Billing Service[^:]*: start only with (.*), which/m.exec(await readLog(plugins, spec))?.[1];
    const access = 'AUTH_ISSUER, AUTH_JWKS_URL';
    expect(await readMissing([NEST])).toBe(`${access}, AUTH_TOKEN_URL, AUTH_CLIENT_SECRET`);
    expect(await readMissing([NEST, SPIRE])).toBe(`${access}, AUTH_TOKEN_URL`);
    // Nobody calls `Billing Service`, so it checks no callers.
    const open = buildClientSpec((spec) => void (spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => to.id !== 'pay'))));
    expect(await readMissing([NEST], open)).toBe('AUTH_TOKEN_URL, AUTH_CLIENT_SECRET');
    expect(await readMissing([NEST, SPIRE], open)).toBeUndefined();
  });

  it('writes only what an app uses', async () => {
    const store = await render([NEST, SPIRE]);
    const files = (app: string) => store.list().filter((path) => path.startsWith(`${app}/src/spire/`)).map((path) => path.split('/').pop()!).sort();
    expect(files('services/catalog')).toEqual(['identity.ts', 'spire.module.ts']);
    expect(files('services/orders')).toEqual(['caller.provider.ts', 'identity.ts', 'spire-fetch.ts', 'spire.module.ts']);
  });

  it('has no imports that go in a circle', async () => {
    const store = await render([NEST, SPIRE]);
    const root = 'services/orders/src/';
    const seen = new Set<string>();
    const walk = (path: string, trail: string[]): void => {
      expect(trail).not.toContain(path);
      if (seen.has(path)) return;
      // The relative imports and exports of a file, those of types only left out.
      for (const [, from] of store.read(path)!.matchAll(/^(?:import|export) (?!type ).*from '(\.[^']*)';$/gm)) walk(join(dirname(path), `${from}.ts`), [...trail, path]);
      seen.add(path);
    };
    walk(`${root}main.ts`, []);
    for (const file of ['access-control/issuer-keys.ts', 'spire/spire-fetch.ts']) expect(seen).toContain(`${root}${file}`);
  });

  it('needs no token at all in an app that checks no callers', async () => {
    const spec = buildClientSpec((each) => void (each.connections = Object.fromEntries(Object.entries(each.connections).filter(([, { to }]) => to.id !== 'pay'))));
    const store = await render([NEST, SPIRE], spec);
    expect(store.read(`${BILLING}/src/service-clients/service-tokens.ts`)).toContain('its certificate alone says who calls');
    expect(store.read(`${BILLING}/package.json`)).not.toContain('oauth2-client');
    expect(store.read(`${BILLING}/package.json`)).toContain('"@nestjs/core"');
    expect(store.read(`${BILLING}/.env-example`)).not.toContain('AUTH_');
    expect(store.read(`${BILLING}/README.md`)).not.toContain('AUTH_TOKEN_URL');
  });

  it('needs no token either in an app that checks its callers and calls nobody for them', async () => {
    const byFunction = buildClientSpec((spec) => Object.values(spec.connections).forEach(({ from, to }) => from.type === 'endpoint' && to.type === 'endpoint' && Object.assign(from, fn('nightly'))));
    const store = await render([NEST, SPIRE], byFunction);
    expect(store.read(`${BILLING}/src/service-clients/service-tokens.ts`)).toContain('its certificate alone says who calls');
    expect(store.read(`${BILLING}/package.json`)).not.toContain('oauth2-client');
    expect(store.read(`${BILLING}/.env-example`)).toContain('AUTH_ISSUER');
    for (const file of ['.env-example', 'README.md']) expect(store.read(`${BILLING}/${file}`)).not.toContain('AUTH_TOKEN_URL');
    expect(await readLog([NEST, SPIRE], byFunction)).not.toContain('AUTH_TOKEN_URL');
  });

  it('shows the certificate alone for what only functions call, beside the calls for a user', async () => {
    const store = await render([NEST, SPIRE], buildClientSpec((spec) => Object.values(spec.connections).forEach(({ from, to }) => to.id === 'removeShipment' && Object.assign(from, fn('nightly')))));
    expect(store.read(`${BILLING}/src/service-clients/service-tokens.ts`)).toContain('getOwnToken(_audience: string): Promise<undefined>');
    expect(store.read(`${BILLING}/README.md`)).toContain('What only functions call gets no token: this app calls as itself.');
    expect((await render([NEST, SPIRE])).read(`${BILLING}/src/service-clients/service-tokens.ts`)).not.toContain('getOwnToken');
  });

  it('leaves the token files out where no called app checks its callers', async () => {
    const store = await render([NEST, SPIRE], buildClientSpec((spec) => void (spec.connections = connectionsOf([ep('charge'), ep('browse')]))));
    expect(store.list().filter((path) => path.endsWith('service-tokens.ts'))).toEqual([]);
    expect(store.read(`${BILLING}/src/service-clients/call-service.ts`)).toContain('await fetchService(');
  });

  it('works for a workload of several services', async () => {
    const store = await render([NEST, SPIRE], { ...buildClientSpec(), workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'catalog'] }]) } as never);
    expect(store.read('services/shop/src/main.ts')).toContain('httpsOptions: readServerOptions()');
    expect(store.read('services/shop/src/access-control/access-control.module.ts')).toContain('CallerProvider');
  });

  it('counts the front door as no service only where there is one', async () => {
    const alone = await render([NEST, SPIRE]);
    expect(alone.read('services/orders/src/spire/caller.provider.ts')).not.toContain('FRONT_DOOR');
    const behind = await render([NEST, ...DEPLOYMENT, SPIRE]);
    expect(behind.read('services/orders/src/spire/caller.provider.ts')).toContain("const FRONT_DOOR = 'edge-proxy';");
  });

  it('switches SPIRE off under Docker Compose, once per app', async () => {
    const compose = (await render([NEST, ...DEPLOYMENT, SPIRE])).read('deployment-config/compose/docker-compose.yaml')!;
    expect(compose.match(/^ {6}SPIFFE_MTLS: "off"$/gm)).toHaveLength(3);
  });

  it('lets Envoy show its certificate to the apps and check theirs', async () => {
    const spec = buildDeployableSpec();
    const chart = renderChart(await render([NEST, ...DEPLOYMENT, SPIRE], spec));
    expect(chart).toContain('exact: "spiffe://example.org/ns/billing/sa/billing"');
    expect(chart).toContain('- name: spire_agent');
    const plain = renderChart(await render([NEST, ...DEPLOYMENT], spec));
    expect(plain).not.toContain('- name: spire_agent');
    expect(plain).toContain('# Plain HTTP to the workload');
  });

  it('says so when the gateway would call the apps without TLS', async () => {
    expect(await readLog([NEST, HELM, SPIRE])).toContain('Billing Service: the gateway cannot reach them');
    expect(await readLog([NEST, ...DEPLOYMENT, SPIRE])).not.toContain('cannot reach');
    expect(await readLog([NEST, SPIRE])).not.toContain('cannot reach');
  });

  it('stops the render when genara/nestjs writes something else', () => {
    expect(() => replaceTexts('main.ts', 'one', [['two', 'three']])).toThrow('main.ts: expected once: two');
    expect(() => replaceTexts('main.ts', 'two two', [['two', 'three']])).toThrow('main.ts: expected once: two');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack([NEST, ...DEPLOYMENT, SPIRE]));
  });
});
