import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { CASES, type Issuer, nameStatuses, readStatuses, startIssuer } from './access-cases';
import { buildAccessSpec } from './access-fixture';
import { callApp, callTogether, type Door, startDoor } from './issuer-door';
import { type RunningApp, startApp } from './running-app';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const { manifest } = parsed;

const stack = (specData: StackInput['specData']): StackInput => ({
  plugins: [{ manifest, module }],
  services: [],
  spec: stubSpec(),
  specData: { ...specData, plugins: [{ id: 'genara/nestjs', version: manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }] } as never,
});

const render = async (specData: StackInput['specData'] = buildAccessSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const CONTROLLER = 'services/orders/src/orders/orders.controller.ts';

describe('genara/nestjs access check as written', () => {
  it('declares what it enforces, so the export of a project with roles is not refused', () => {
    expect(manifest.contributes.enforcesAccess).toEqual(['ROLE', 'AUTHENTICATED']);
  });

  it('puts the callers of the model on every route', async () => {
    const { store } = await render();
    const controller = store.read(CONTROLLER)!;
    expect(controller).toMatch(/@AllowSignedIn\(\)\n\s+listOrders\(/);
    expect(controller).toMatch(/@AllowCallers\(\{ roles: \['admin'\] \}\)\n\s+deleteOrder\(/);
    expect(controller).toMatch(/@AllowCallers\(\{ services: \['billing-service'\] \}\)\n\s+markPaid\(/);
    expect(controller).toMatch(/@AllowCallers\(\{ roles: \['admin'\], services: \['billing-service'\] \}\)\n\s+exportOrders\(/);
    // Nobody may call it: no rule stands there, and the app refuses a route without one.
    expect(controller).toMatch(/@Get\('\/orders\/unused'\)\n\s+unused\(/);
    expect(store.read('services/orders/src/products/products.controller.ts')).toMatch(/@Public\(\)\n\s+listProducts\(/);
    expect(store.read('services/orders/src/health/health.controller.ts')).toContain('@Public()\n@Controller()');
  });

  it('writes no check into an app whose routes have no rule to check', async () => {
    const { store } = await render();
    for (const name of ['catalog', 'Billing Service']) {
      expect(store.list().filter((path) => path.startsWith(`services/${name}/src/access-control/`))).toEqual([]);
      expect(store.read(`services/${name}/package.json`)).not.toContain('@nestjs/auth');
      expect(store.read(`services/${name}/.env-example`)).not.toContain('AUTH_ISSUER');
      expect(store.read(`services/${name}/src/health/health.controller.ts`)).not.toContain('Public');
    }
    expect(store.read('services/orders/package.json')).toContain('"@nestjs/authentication"');
  });

  it('names the two variables until the model has them, then leaves them to the model', async () => {
    const before = await render();
    expect(before.store.read('services/orders/.env-example')).toContain('AUTH_JWKS_URL=');
    expect(before.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([expect.stringMatching(/^warn: orders: /)]);

    const after = await render(
      buildAccessSpec((spec) => {
        for (const [id, name] of [['iss', 'AUTH_ISSUER'], ['jwks', 'AUTH_JWKS_URL']] as const) {
          spec.variables[id] = { id, name, value: 'https://id.example.com', kind: 'plaintext' } as (typeof spec.variables)[string];
          spec.variableServiceAssociations[id] = { id, variableId: id, serviceId: 'orders' } as (typeof spec.variableServiceAssociations)[string];
        }
      }),
    );
    expect(after.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([]);
    expect(after.store.read('services/orders/.env-example')).toContain('AUTH_ISSUER=https://id.example.com');
  });

  it('says that a route only an external tool calls is refused', async () => {
    const { log } = await render();
    expect(log).toContainEqual(expect.stringMatching(/^warn: orders: only an external tool calls PUT \/orders\/hook,/));
  });

  it('leaves an app alone that only other services call', async () => {
    const { store } = await render(
      buildAccessSpec((spec) => {
        spec.connections = Object.fromEntries(Object.entries(spec.connections).filter(([, { from }]) => from.id !== 'signed' && from.id !== 'admin'));
      }),
    );
    expect(store.read(CONTROLLER)).toContain('markPaid(');
    expect(store.list().filter((path) => path.includes('access-control'))).toEqual([]);
  });

  it('checks one token for all services of a workload', async () => {
    const both = buildAccessSpec();
    const { store } = await render({ ...both, workloads: workloadsOf([{ name: 'shop', serviceIds: ['orders', 'billing'] }]) } as never);
    expect(store.read('services/shop/src/access-control/token.provider.ts')).toContain("audience: 'shop'");
    expect(store.read('services/shop/src/orders/orders/orders.controller.ts')).not.toContain('markPaid');
  });

  it('knows a service in a workload by the name of the workload, which its tokens carry', async () => {
    const { store } = await render({ ...buildAccessSpec(), workloads: workloadsOf([{ name: 'back office', serviceIds: ['billing', 'catalog'] }]) } as never);
    expect(store.read(CONTROLLER)).toMatch(/@AllowCallers\(\{ services: \['back-office'\] \}\)\n\s+markPaid\(/);
  });

  it('keeps its folder free of a resource with the same name', async () => {
    const { store } = await render(
      buildAccessSpec((spec) => {
        spec.endpoints.listOrders!.path = '/access-control';
      }),
    );
    expect(store.read('services/orders/src/access-control-resource/access-control-resource.controller.ts')).toContain('listOrders(');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(buildAccessSpec()));
  });
});

describe('genara/nestjs access check in the running app', () => {
  let issuer: Issuer;
  let app: RunningApp;

  beforeAll(async () => {
    issuer = await startIssuer();
    app = await startApp((await render()).store, 'orders', issuer.env);
  }, 30_000);

  afterAll(async () => {
    await app?.stop();
    issuer?.stop();
  });

  it.each(CASES)('%s', async (name, expected) => {
    expect(await readStatuses(app.base, issuer.tokens[name])).toEqual(nameStatuses(expected));
  });

  it('keeps the health routes open', async () => {
    expect((await fetch(`${app.base}/health`)).status).toBe(200);
    expect((await fetch(`${app.base}/ready`)).status).toBe(200);
  });

  it('does not start without the address of the keys', async () => {
    const process_ = Bun.spawn([process.execPath, 'src/main.ts'], { cwd: app.folder, env: { PATH: process.env.PATH, PORT: '0', AUTH_ISSUER: issuer.env.AUTH_ISSUER }, stdout: 'pipe', stderr: 'pipe' });
    expect(await process_.exited).not.toBe(0);
  });

  describe('while the keys load', () => {
    let door: Door;
    let lonely: RunningApp;

    beforeAll(async () => {
      door = await startDoor(issuer);
      lonely = await startApp((await render()).store, 'orders', door.env);
    }, 30_000);

    afterAll(async () => {
      await lonely?.stop();
      door?.stop();
    });

    it('answers 503 while the issuer is away, and 401 for what no key could make valid', async () => {
      door.isAway = true;
      expect(await callTogether(lonely.base, issuer.tokens.admin)).toEqual([503]);
      expect(await callApp(lonely.base, undefined)).toBe(401);
      expect(await callApp(lonely.base, 'nonsense')).toBe(401);
      expect((await fetch(`${lonely.base}/products`)).status).toBe(200);
      Object.assign(door, { isAway: false, loads: 0 });
      await Bun.sleep(1100);
      expect(await callTogether(lonely.base, issuer.tokens.admin)).toEqual([200]);
      expect(door.loads).toBe(1);
    });

    it('asks an issuer that is away at most once in a second', async () => {
      const { IssuerKeys } = (await import(join(app.folder, 'src/access-control/issuer-keys.ts'))) as { IssuerKeys: new (url: string, options: object) => { getKey(header: object): Promise<unknown> } };
      let now = 0;
      let asked = 0;
      const refuse = () => Promise.reject(new Error(`away ${++asked}`));
      const keys = new IssuerKeys(door.env.AUTH_JWKS_URL, { now: () => now, fetch: refuse });
      const load = () => Promise.all(Array.from({ length: 20 }, () => keys.getKey({ alg: 'ES256', kid: 'k1' }).then(() => 'found', (error: Error) => error.message)));
      const away = new Set(['The issuer of the tokens does not answer']);
      for (const [time, count] of [[0, 1], [999, 1], [1000, 2], [1500, 2], [2000, 3]] as const) {
        now = time;
        expect(new Set(await load())).toEqual(away);
        expect(asked).toBe(count);
      }
    });

    it('lets every request wait for the keys another one loads', async () => {
      const { IssuerKeys } = (await import(join(app.folder, 'src/access-control/issuer-keys.ts'))) as { IssuerKeys: new (url: string, options: object) => { getKey(header: object): Promise<unknown> } };
      let now = 0;
      const load = (count: number, header: object): Promise<string[]> =>
        Promise.all(Array.from({ length: count }, () => keys.getKey(header).then(() => 'found', (error: Error) => error.message)));
      const keys = new IssuerKeys(door.env.AUTH_JWKS_URL, { now: () => now });
      const known = { alg: 'ES256', kid: 'k1' };
      const added = { alg: 'RS256', kid: 'k2' };
      Object.assign(door, { isAway: false, ids: ['k1'], loads: 0 });
      expect(new Set(await load(20, known))).toEqual(new Set(['found']));
      expect(door.loads).toBe(1);
      // The library loads again for an unknown key at most every 30 seconds.
      expect(new Set(await load(20, added))).toEqual(new Set(['no matching key']));
      expect(door.loads).toBe(1);
      now = 31_000;
      door.ids.push('k2');
      expect(new Set(await load(20, added))).toEqual(new Set(['found']));
      expect(door.loads).toBe(2);
      now = 62_000;
      expect(new Set(await load(20, { alg: 'RS256', kid: 'made up' }))).toEqual(new Set(['no matching key']));
      expect(door.loads).toBe(3);
      now = 93_000;
      door.isAway = true;
      expect(await load(1, added)).toEqual(['found']);
      expect(new Set(await load(20, { alg: 'RS256', kid: 'made up' }))).toEqual(new Set(['no matching key']));
    });
  });
});
