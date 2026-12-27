import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { CASES, type Issuer, nameStatuses, readStatuses, ROUTES, startIssuer } from '../../nestjs/tests/access-cases';
import { buildAccessSpec } from '../../nestjs/tests/access-fixture';
import manifestJson from '../plugin.json';
import module from '../src/apply';

type Spec = ReturnType<typeof buildAccessSpec>;

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

/** The three services as one app named orders, the name its tokens are for; a GET of `uiService` becomes a page. */
const buildStack = (uiService: string, change: (spec: Spec) => void = () => undefined): StackInput => {
  const specData = buildAccessSpec((spec) => {
    Object.assign(spec, {
      workloads: workloadsOf([{ name: 'orders', serviceIds: ['orders', 'catalog'] }]),
      plugins: [{ id: 'genara/nestjs', version: '0.20.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }],
    });
    change(spec);
  });
  const plugins = [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(manifestJson), module, config: { options: { uiService, cliService: 'none' } } },
  ];
  return { plugins, services: [], spec: stubSpec(), specData };
};

const render = async (uiService: string, change?: (spec: Spec) => void) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(uiService, change));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const APP = 'services/orders/src';

describe('genara/nextjs access check as written', () => {
  it('checks the caller of a route handler before the service is called, and leaves a public one open', async () => {
    const { store } = await render('catalog');
    const exported = store.read(`${APP}/app/api/orders/orders/export/route.ts`)!;
    expect(exported).toContain('return handle(async () => {\n    await checkCaller(request.headers, { roles: ["admin"], services: ["billing-service"] });\n    return (await getService');
    expect(store.read(`${APP}/app/api/orders/orders/route.ts`)).toContain('    await checkCaller(request.headers);\n');
    expect(store.read(`${APP}/app/api/orders/products/route.ts`)).not.toContain('checkCaller');
  });

  it('checks the caller of a page, and says that a browser sends no token', async () => {
    const { store, log } = await render('orders');
    const page = store.read(`${APP}/app/orders/page.tsx`)!;
    expect(page).toContain("import { headers } from 'next/headers';\nimport { checkCaller } from '../../server/access';\n");
    expect(page).toContain('  try {\n    await checkCaller(await headers());\n    data = await');
    // Nobody may see a page no connection leads to.
    expect(store.read(`${APP}/app/orders/unused/page.tsx`)).toContain('await checkCaller(await headers(), {});');
    expect(store.read(`${APP}/app/products/page.tsx`)).not.toContain('checkCaller');
    expect(log).toContainEqual(expect.stringMatching(/^warn: .*\/orders\/export.*: these pages ask for a token/));
  });

  it('writes no check on top of an app that has none', async () => {
    const { store, log } = await render('orders', (spec) => {
      for (const [id, connection] of Object.entries(spec.connections)) if (connection.from.type === 'actor' && connection.from.id !== 'world') delete spec.connections[id];
    });
    expect(store.read(`${APP}/server/access.ts`)).toBeNull();
    expect(store.list().filter((path) => path.startsWith(`${APP}/`) && store.read(path)!.includes('checkCaller'))).toEqual([]);
    expect(store.read('services/orders/next.config.mjs')).not.toContain('authentication');
    expect(log.join('\n')).not.toContain('ask for a token');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack('orders'));
  });
});

describe('genara/nextjs access check in the running app', () => {
  // Below the plugin, so the app finds the packages of the workspace.
  const folder = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
  let issuer: Issuer;
  let app: Bun.Subprocess<'ignore', 'pipe', 'pipe'> | undefined;
  let base: string;

  beforeAll(async () => {
    issuer = await startIssuer();
    // One UI service with one page: every route of orders stays a route handler.
    const { store } = await render('catalog');
    const prefix = 'services/orders/';
    for (const path of store.list().filter((entry) => entry.startsWith(prefix))) {
      const target = join(folder, path.slice(prefix.length));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const { port: free } = probe.address() as AddressInfo;
        probe.close(() => resolve(free));
      });
    });
    const env = { ...process.env, ...issuer.env, GENARA_DATA_DIR: join(folder, 'data'), NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'development' as const };
    base = `http://localhost:${port}`;
    app = Bun.spawn(['node', Bun.resolveSync('next/dist/bin/next', import.meta.dir), 'dev', '-p', String(port)], { cwd: folder, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    for (let i = 0; i < 300 && app.exitCode === null && !(await fetch(`${base}/api/orders/products`).then((answer) => answer.ok, () => false)); i++) await Bun.sleep(200);
    const answer = await fetch(`${base}/api/orders/products`).catch(() => undefined);
    if (answer?.ok !== true) {
      app.kill();
      throw new Error(`${await answer?.text()}\n${await new Response(app.stdout).text()}${await new Response(app.stderr).text()}`);
    }
  }, 120_000);

  afterAll(async () => {
    app?.kill();
    await app?.exited;
    issuer?.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  it.each(CASES)('%s', async (name, expected) => {
    // A route no actor calls has no route handler: 404, or 405 where the path has one for another method.
    const missing = (status: number, route: string): number => (['PUT /orders/1/paid', 'GET /orders/unused', 'PUT /orders/hook'].includes(route) ? -1 : status);
    const statuses = await readStatuses(`${base}/api/orders`, issuer.tokens[name]);
    const reached = Object.fromEntries(Object.entries(statuses).map(([route, status]) => [route, missing(status, route)]));
    expect(reached).toEqual(nameStatuses(expected.map((status, index) => missing(status, ROUTES[index]!))));
  }, 60_000);

  it('names the scheme in a 401', async () => {
    expect((await fetch(`${base}/api/orders/orders`)).headers.get('www-authenticate')).toBe('Bearer');
  });
});
