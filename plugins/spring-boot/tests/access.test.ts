import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import { CASES, type Issuer, nameStatuses, readStatuses, startIssuer } from '../../nestjs/tests/access-cases';
import { buildAccessSpec } from '../../nestjs/tests/access-fixture';
import { callApp, callTogether, startDoor } from '../../nestjs/tests/issuer-door';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type App, CLEANUP_MS, hasImage, readLog, runApp, startApp, stopApp } from './running-app';

type Spec = ReturnType<typeof buildAccessSpec>;

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest = parsed.manifest;
const SECURITY = 'services/orders/src/main/java/app/orders/security/SecurityConfiguration.java';

const render = async (specData: Spec = buildAccessSpec()) => {
  const store = new MemoryStore();
  const services = Object.keys(specData.services).map((id) => ({ id }));
  const result = await runStack(store, { plugins: [{ manifest, module }], services, spec: stubSpec(), specData });
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const setVariables = (spec: Spec): void => {
  for (const [id, name] of [['iss', 'AUTH_ISSUER'], ['jwks', 'AUTH_JWKS_URL']] as const) {
    spec.variables[id] = { id, name, value: 'https://id.example.com', kind: 'plaintext' } as Spec['variables'][string];
    spec.variableServiceAssociations[id] = { id, variableId: id, serviceId: 'orders' } as Spec['variableServiceAssociations'][string];
  }
};

describe('genara/spring-boot access check as written', () => {
  it('declares what it enforces, so the export of a project with roles is not refused', () => {
    expect(manifest.contributes.enforcesAccess).toEqual(['ROLE', 'AUTHENTICATED']);
  });

  it('writes one rule per route, the most specific path first, and refuses every other request', async () => {
    const rules = (await render()).store.read(SECURITY)!.split('\n').filter((line) => line.includes('HttpMethod.') || line.includes('anyRequest'));
    expect(rules.map((line) => line.trim())).toEqual([
      '.requestMatchers(HttpMethod.GET, "/orders/export").hasAnyAuthority("ROLE_admin", "SERVICE_billing-service")',
      '.requestMatchers(HttpMethod.GET, "/orders/unused").denyAll()',
      '.requestMatchers(HttpMethod.PUT, "/orders/hook").denyAll()',
      '.requestMatchers(HttpMethod.GET, "/products").permitAll()',
      '.requestMatchers(HttpMethod.GET, "/orders").authenticated()',
      '.requestMatchers(HttpMethod.PUT, "/orders/{id}/paid").hasAnyAuthority("SERVICE_billing-service")',
      '.requestMatchers(HttpMethod.DELETE, "/orders/{id}").hasAnyAuthority("ROLE_admin")',
      '.anyRequest().denyAll())',
    ]);
  });

  it('writes no check into a service whose routes have no rule to check', async () => {
    const { store } = await render();
    expect(store.list().filter((path) => path.includes('/security/'))).toEqual([SECURITY.replace('SecurityConfiguration', 'IssuerClientConfiguration'), SECURITY]);
    for (const name of ['catalog', 'Billing Service']) {
      expect(store.read(`services/${name}/pom.xml`)).not.toContain('spring-boot-starter-security');
      expect(store.read(`services/${name}/src/main/resources/application.yml`)).not.toContain('AUTH_ISSUER');
    }
  });

  it('names the two variables until the model has them, then leaves them to the model', async () => {
    const before = await render();
    expect(before.store.read('services/orders/.env-example')).toContain('AUTH_JWKS_URL=\n');
    expect(before.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([expect.stringMatching(/^warn: orders: /)]);
    const after = await render(buildAccessSpec(setVariables));
    expect(after.log.filter((line) => line.includes('AUTH_ISSUER'))).toEqual([]);
    expect(after.store.read('services/orders/.env-example')).toContain('AUTH_ISSUER="https://id.example.com"\n');
  });

  it('says that a route only an external tool calls is refused', async () => {
    expect((await render()).log).toContainEqual(expect.stringMatching(/^warn: orders: only an external tool calls PUT \/orders\/hook,/));
  });
});

// Fails after the check of the route, as code of a handler can.
const FAILING = `package app.orders.web;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;

@Configuration
class Failing implements WebMvcConfigurer {
  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(new HandlerInterceptor() {
      @Override
      public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (request.getDispatcherType() == DispatcherType.REQUEST && request.getHeader("x-fail") != null) throw new IllegalStateException("internal detail");
        return true;
      }
    });
  }
}
`;

describe.skipIf(!hasImage)('genara/spring-boot access check in the running app', () => {
  let issuer: Issuer;
  let app: App;
  let base: string;

  beforeAll(async () => {
    issuer = await startIssuer('host.docker.internal');
    app = await startApp((await render()).store, 'services/orders', issuer.env, undefined, { 'src/main/java/app/orders/web/Failing.java': FAILING });
    base = app.base;
  }, 600_000);

  afterAll(() => {
    stopApp(app);
    issuer?.stop();
  }, CLEANUP_MS);

  it.each(CASES)('%s', async (name, expected) => {
    // Spring Security checks a token wherever it is sent, so an invalid one is refused on a public route too.
    const [open, ...rest] = expected;
    const isInvalid = issuer.tokens[name] !== undefined && rest.every((status) => status === 401);
    expect(await readStatuses(base, issuer.tokens[name])).toEqual(nameStatuses([isInvalid ? 401 : open!, ...rest]));
  });

  it('refuses a path no rule names, and keeps the status of a request that failed', async () => {
    const headers = { authorization: `Bearer ${issuer.tokens.admin}` };
    // Without the rule for the ERROR dispatch the answer would be 401 or 403.
    const failed = await fetch(`${base}/products`, { headers: { 'x-fail': '1' } });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain('internal detail');
    expect((await fetch(`${base}/nowhere`, { headers })).status).toBe(403);
    expect((await fetch(`${base}/orders`)).headers.get('www-authenticate')).toStartWith('Bearer');
  });

  it('does not start without the variables', () => {
    for (const env of [{}, { AUTH_ISSUER: '', AUTH_JWKS_URL: '' }]) expect(runApp(app.folder, env).code).not.toBe(0);
  }, 120_000);

  it('answers 503 while the issuer is away, and loads the keys once in 30 seconds however many tokens name an unknown one', async () => {
    const door = await startDoor(issuer, 'host.docker.internal');
    door.isAway = true;
    door.ids = ['k1'];
    const lonely = await startApp((await render()).store, 'services/orders', door.env);
    const [known, added] = [issuer.tokens.admin, issuer.tokens['admin with an RSA key']];
    try {
      expect(await callTogether(lonely.base, known)).toEqual([503]);
      expect(await callApp(lonely.base, 'nonsense')).toBe(401);
      expect((await fetch(`${lonely.base}/products`)).status).toBe(200);
      door.isAway = false;
      await Bun.sleep(1100);
      expect(await callTogether(lonely.base, known)).toEqual([200]);
      expect(door.loads).toBe(1);
      expect(await callTogether(lonely.base, added)).toEqual([401]);
      expect(await callTogether(lonely.base, added)).toEqual([401]);
      expect(door.loads).toBe(1);
      door.ids.push('k2');
      await Bun.sleep(30_000);
      expect(await callTogether(lonely.base, added)).toEqual([200]);
      expect(door.loads).toBe(2);
      expect(readLog(lonely)).toContain('A token cannot be checked');
    } finally {
      stopApp(lonely);
      door.stop();
    }
  }, 300_000);
});
