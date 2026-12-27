import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import { CASES, type Issuer, nameStatuses, readStatuses, startIssuer } from '../../nestjs/tests/access-cases';
import { buildAccessSpec } from '../../nestjs/tests/access-fixture';
import { callApp, callTogether, startDoor } from '../../nestjs/tests/issuer-door';
import { manifest, stack } from './fixtures';
import { findPython, runRuff } from './python';

type Spec = ReturnType<typeof buildAccessSpec>;

const render = async (spec: Spec = buildAccessSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(spec));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const setVariables = (spec: Spec): void => {
  for (const [id, name] of [['iss', 'AUTH_ISSUER'], ['jwks', 'AUTH_JWKS_URL']] as const) {
    spec.variables[id] = { id, name, value: 'https://id.example.com', kind: 'plaintext' } as Spec['variables'][string];
    spec.variableServiceAssociations[id] = { id, variableId: id, serviceId: 'orders' } as Spec['variableServiceAssociations'][string];
  }
};

const root = mkdtempSync(join(tmpdir(), 'fastapi-access-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Writes a rendered service to disk and returns its folder. */
function writeService(store: MemoryStore, name: string, folder: string): string {
  const prefix = `services/${name}/`;
  for (const path of store.list().filter((entry) => entry.startsWith(prefix))) {
    const target = join(root, folder, path.slice(prefix.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, store.read(path)!);
  }
  return join(root, folder);
}

describe('genara/fastapi access check as written', () => {
  it('declares what it enforces, so the export of a project with roles is not refused', () => {
    expect(manifest.contributes.enforcesAccess).toEqual(['ROLE', 'AUTHENTICATED']);
  });

  it('puts the callers of the model on every route', async () => {
    const routes = (await render()).store.read('services/orders/app/routes.py')!;
    expect(routes).toContain('@router.get("/products", operation_id="listProducts")\n');
    expect(routes).toContain('operation_id="listOrders", dependencies=[Depends(read_caller)])');
    expect(routes).toContain('dependencies=[Depends(AllowCallers(roles=["admin"]))]');
    expect(routes).toContain('dependencies=[Depends(AllowCallers(services=["billing-service"]))]');
    expect(routes).toContain('dependencies=[Depends(AllowCallers(roles=["admin"], services=["billing-service"]))]');
    // Nobody may call it: the rule names no one.
    expect(routes).toContain('operation_id="unused", dependencies=[Depends(AllowCallers())])');
  });

  it('writes no check into a service whose routes have no rule to check', async () => {
    const { store } = await render();
    for (const name of ['catalog', 'Billing Service']) {
      expect(store.read(`services/${name}/app/access_control.py`)).toBeNull();
      expect(store.read(`services/${name}/app/main.py`)).not.toContain('load_issuer');
      expect(store.read(`services/${name}/requirements.txt`)).not.toContain('jwt');
      expect(store.read(`services/${name}/.env-example`)).not.toContain('AUTH_ISSUER');
    }
    expect(store.read('services/orders/requirements.txt')).toContain('fastapi[standard]>=0.122,<1\n');
    expect(store.read('services/orders/requirements.txt')).toContain('pyjwt[crypto]>=2.14,<3\n');
  });

  it('names the two variables until the model has them, then leaves them to the model', async () => {
    const before = await render();
    expect(before.store.read('services/orders/.env-example')).toContain('AUTH_JWKS_URL=\n');
    expect(before.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([expect.stringMatching(/^warn: orders: /)]);
    const after = await render(buildAccessSpec(setVariables));
    expect(after.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([]);
    expect(after.store.read('services/orders/.env-example')).toContain('AUTH_ISSUER=https://id.example.com\n');
    expect(after.store.read('services/orders/app/main.py')).toContain('    app.state.settings = load_settings()\n    load_issuer()\n    yield\n');
  });

  it('says that a route only an external tool calls is refused', async () => {
    expect((await render()).log).toContainEqual(expect.stringMatching(/^warn: orders: only an external tool calls PUT \/orders\/hook,/));
  });

  it('tells the README who may call', async () => {
    const readme = (await render()).store.read('services/orders/README.md')!;
    expect(readme).toContain('GET /orders/export, role `admin` or service `billing-service`');
    expect(readme).toContain('- `aud` with `orders`');
  });

  it('is written as ruff formats it, however many callers a route has', async () => {
    const many = (count: number) => buildAccessSpec((spec) => {
      setVariables(spec);
      for (let index = 0; index < count; index++) {
        const id = `role-${index}`;
        spec.actors![id] = { ...spec.actors!.admin!, id, name: `regional manager ${index}`, identity: { kind: 'role', role: `regional-manager-${index}` } } as NonNullable<Spec['actors']>[string];
        spec.connections[id] = { id, from: { type: 'actor', id }, to: { type: 'endpoint', id: 'exportOrders' } } as Spec['connections'][string];
      }
    });
    for (const count of [0, 1, 2, 3, 4, 8]) {
      const folder = writeService((await render(many(count))).store, 'orders', `ruff-${count}`);
      for (const file of ['routes.py', 'access_control.py', 'main.py']) expect(`${count} ${runRuff(join(folder, 'app', file))}`).toBe(`${count} clean`);
    }
  }, 60_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(buildAccessSpec()));
  });
});

describe('genara/fastapi access check in the running app', () => {
  const python = findPython(['fastapi[standard]>=0.122,<1', 'pyjwt[crypto]>=2.14,<3'], ['fastapi', 'uvicorn', 'jwt', 'cryptography']);
  let issuer: Issuer;
  let app: Bun.Subprocess<'ignore', 'pipe', 'pipe'>;
  let folder: string;
  let base: string;

  beforeAll(async () => {
    issuer = await startIssuer();
    folder = writeService((await render()).store, 'orders', 'running');
    ({ app, base } = await start(issuer.env));
  }, 90_000);

  const start = async (variables: Issuer['env']): Promise<{ app: typeof app; base: string }> => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const { port: free } = probe.address() as AddressInfo;
        probe.close(() => resolve(free));
      });
    });
    const address = `http://localhost:${port}`;
    const started = Bun.spawn([...python, '-m', 'app.main'], { cwd: folder, env: { ...process.env, ...variables, PORT: String(port) }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    for (let i = 0; i < 600 && started.exitCode === null && !(await fetch(address).then(() => true, () => false)); i++) await Bun.sleep(100);
    if (started.exitCode !== null) throw new Error(await new Response(started.stderr).text());
    return { app: started, base: address };
  };

  afterAll(async () => {
    app?.kill();
    await app?.exited;
    issuer?.stop();
  });

  it.each(CASES)('%s', async (name, expected) => {
    expect(await readStatuses(base, issuer.tokens[name])).toEqual(nameStatuses(expected));
  });

  it('names the scheme in a 401 and in the OpenAPI document', async () => {
    expect((await fetch(`${base}/orders`)).headers.get('www-authenticate')).toBe('Bearer');
    expect((await fetch(`${base}/orders`, { headers: { authorization: 'Bearer nonsense' } })).headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
    // The app serves no document, so it is asked for one directly.
    const described = Bun.spawnSync([...python, '-c', 'import json; from app.main import app; print(json.dumps(app.openapi()))'], { cwd: folder });
    const document = JSON.parse(described.stdout.toString()) as { paths: Record<string, Record<string, { security?: unknown }>>; components: { securitySchemes: unknown } };
    expect(document.components.securitySchemes).toEqual({ HTTPBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } });
    expect(document.paths['/orders']!.get!.security).toEqual([{ HTTPBearer: [] }]);
    expect(document.paths['/products']!.get!.security).toBeUndefined();
  });

  it('loads without the variables, as the import check of the pipeline does, and does not start without them', async () => {
    const env = { ...process.env, AUTH_ISSUER: issuer.env.AUTH_ISSUER, PORT: '0' };
    expect(Bun.spawnSync([...python, '-c', 'import app.main'], { cwd: folder, env }).exitCode).toBe(0);
    const started = Bun.spawnSync([...python, '-m', 'app.main'], { cwd: folder, env, timeout: 30_000 });
    expect(started.exitCode).not.toBe(0);
    expect(started.stderr.toString()).toContain('AUTH_ISSUER and AUTH_JWKS_URL must be set');
  }, 60_000);

  it('answers 503 while the issuer is away or answers nonsense, and works once it is back', async () => {
    const door = await startDoor(issuer);
    const nonsense = createServer((_request, response) => void response.end('<html>'));
    await new Promise<void>((resolve) => void nonsense.listen(0, resolve));
    const lonely = await start(door.env);
    const confused = await start({ ...issuer.env, AUTH_JWKS_URL: `http://localhost:${(nonsense.address() as AddressInfo).port}/jwks` });
    try {
      door.isAway = true;
      expect(await callTogether(lonely.base, issuer.tokens.admin)).toEqual([503]);
      expect(await callApp(lonely.base, 'nonsense')).toBe(401);
      expect((await fetch(`${lonely.base}/products`)).status).toBe(200);
      door.isAway = false;
      expect(await callTogether(lonely.base, issuer.tokens.admin)).toEqual([200]);
      expect(door.loads).toBe(1);
      expect(await callApp(confused.base, issuer.tokens.admin)).toBe(503);
    } finally {
      for (const { app: running } of [lonely, confused]) {
        running.kill();
        await running.exited;
      }
      door.stop();
      nonsense.close();
    }
  }, 60_000);
});
