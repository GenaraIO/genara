import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildAccessSpec } from './access-fixture';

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
  const issuer = 'https://id.example.com';
  // Below the plugin, so the app finds the packages of the plugin.
  const folder = mkdtempSync(join(import.meta.dir, '..', '.access-app-'));
  let jwks: Server;
  let app: ReturnType<typeof Bun.spawn>;
  let base = '';
  let tokens: Record<string, string | undefined>;

  beforeAll(async () => {
    const [good, foreign] = await Promise.all([generateKeyPair('ES256'), generateKeyPair('ES256')]);
    const key = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    jwks = createServer((_request, response) => void response.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: [key] })));
    await new Promise<void>((resolve) => jwks.listen(0, resolve));

    const { store } = await render();
    for (const path of store.list().filter((entry) => entry.startsWith('services/orders/'))) {
      const target = join(folder, path.slice('services/orders/'.length));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }

    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => resolve(free));
      });
    });
    app = Bun.spawn([process.execPath, 'src/main.ts'], {
      cwd: folder,
      env: { PATH: process.env.PATH, PORT: String(port), AUTH_ISSUER: issuer, AUTH_JWKS_URL: `http://localhost:${(jwks.address() as AddressInfo).port}/jwks` },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    base = `http://localhost:${port}`;
    for (let i = 0; i < 100 && !(await fetch(`${base}/health`).then((answer) => answer.ok, () => false)); i++) await Bun.sleep(100);

    const sign = (claims: Record<string, unknown>, { exp = '5m', key: signer = good.privateKey }: { exp?: string | number | null; key?: CryptoKey } = {}): Promise<string> => {
      const token = new SignJWT({ iss: issuer, aud: 'orders', sub: 'u1', ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuedAt();
      return (exp === null ? token : token.setExpirationTime(exp)).sign(signer);
    };
    const past = Math.floor(Date.now() / 1000) - 3600;
    tokens = {
      none: undefined,
      user: await sign({ roles: ['customer'], client_id: 'shop-app' }),
      admin: await sign({ roles: ['admin'] }),
      billing: await sign({ sub: 'billing-service', client_id: 'billing-service' }),
      'another service': await sign({ sub: 'catalog', client_id: 'catalog' }),
      'user of billing': await sign({ client_id: 'billing-service' }),
      'user named billing': await sign({ sub: 'billing-service', client_id: 'shop-app' }),
      'roles as text': await sign({ roles: 'admin' }),
      expired: await sign({ roles: ['admin'] }, { exp: past }),
      'without exp': await sign({ roles: ['admin'] }, { exp: null }),
      'without sub': await sign({ roles: ['admin'], sub: undefined }),
      'wrong issuer': await sign({ roles: ['admin'], iss: 'https://evil.example.com' }),
      'wrong audience': await sign({ roles: ['admin'], aud: 'billing-service' }),
      'foreign key': await sign({ roles: ['admin'] }, { key: foreign.privateKey }),
      'alg none': new UnsecuredJWT({ roles: ['admin'] }).setIssuer(issuer).setAudience('orders').setSubject('u1').setExpirationTime('5m').encode(),
      'no token at all': 'nonsense',
    };
  }, 30_000);

  afterAll(async () => {
    app?.kill();
    await app?.exited;
    jwks?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  // public, signed in, admin, billing, admin or billing, nobody, tool only
  const ROUTES = ['GET /products', 'GET /orders', 'DELETE /orders/1', 'PUT /orders/1/paid', 'GET /orders/export', 'GET /orders/unused', 'PUT /orders/hook'];
  const REFUSED = [200, 401, 401, 401, 401, 401, 401];

  it.each([
    ['none', REFUSED],
    ['user', [200, 200, 403, 403, 403, 403, 403]],
    ['admin', [200, 200, 200, 403, 200, 403, 403]],
    ['billing', [200, 200, 403, 200, 200, 403, 403]],
    ['another service', [200, 200, 403, 403, 403, 403, 403]],
    ['user of billing', [200, 200, 403, 403, 403, 403, 403]],
    ['user named billing', [200, 200, 403, 403, 403, 403, 403]],
    ['roles as text', [200, 200, 403, 403, 403, 403, 403]],
    ['expired', REFUSED],
    ['without exp', REFUSED],
    ['without sub', REFUSED],
    ['wrong issuer', REFUSED],
    ['wrong audience', REFUSED],
    ['foreign key', REFUSED],
    ['alg none', REFUSED],
    ['no token at all', REFUSED],
  ])('%s', async (name, expected) => {
    const token = tokens[name];
    const statuses = await Promise.all(
      ROUTES.map(async (route) => {
        const [method, path] = route.split(' ') as [string, string];
        return (await fetch(`${base}${path}`, { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` } })).status;
      }),
    );
    expect(Object.fromEntries(ROUTES.map((route, index) => [route, statuses[index]]))).toEqual(Object.fromEntries(ROUTES.map((route, index) => [route, expected[index]!])));
  });

  it('keeps the health routes open', async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/ready`)).status).toBe(200);
  });

  it('does not start without the address of the keys', async () => {
    const process_ = Bun.spawn([process.execPath, 'src/main.ts'], { cwd: folder, env: { PATH: process.env.PATH, PORT: '0', AUTH_ISSUER: issuer }, stdout: 'pipe', stderr: 'pipe' });
    expect(await process_.exited).not.toBe(0);
  });
});
