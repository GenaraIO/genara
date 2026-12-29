import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import { assertDeterministic } from '@genara-io/plugin-testing';
import { buildAccessSpec } from '@genara/nestjs/tests/access-fixture';
import { buildClientSpec, callByFunctionOnly } from '@genara/nestjs/tests/client-fixture';
import { buildCallingSpec, buildOpenSpec, Callee, type Caller, testCalls, testRenewal } from './call-cases';
import { CALLERS, Cluster, nameCase, nameStatuses } from './caller-cases';
import { callApp, writeApp } from './running-app';
import { buildStack, DEPLOYMENT, readTokenWarnings, render, SPIRE, SPRING_BOOT } from './stack';

const PLUGINS = [SPRING_BOOT, ...DEPLOYMENT, SPIRE];
const JAVA = 'services/orders/src/main/java/app/orders';
const BILLING = 'services/Billing Service';

describe('genara/spire in Spring Boot apps as written', () => {
  it('reads the caller only in an app that checks its callers, and the certificate in every app', async () => {
    const store = await render(PLUGINS, buildAccessSpec());
    expect(store.list().filter((path) => path.includes('/spire/')).sort()).toEqual([
      `${BILLING}/src/main/java/app/billingservice/spire/SpireClientContext.java`,
      ...['CallerFilter', 'SpireClientContext', 'SpireIdentity'].map((name) => `${JAVA}/spire/${name}.java`),
    ]);
    for (const name of ['orders', 'Billing Service', 'catalog']) {
      expect(store.read(`services/${name}/src/main/resources/application.yml`)).toContain('    enabled: ${SPIFFE_MTLS:on}\n    bundle: spire\n');
      expect(store.read(`services/${name}/.env-example`)).toEndWith('\nSPIFFE_MTLS=off\n');
    }
    const alone = await render([SPRING_BOOT, SPIRE], buildAccessSpec());
    expect(alone.read(`${JAVA}/spire/SpireIdentity.java`)).not.toContain('FrontDoor');
    await assertDeterministic(buildStack(PLUGINS, buildAccessSpec()));
  });

  it('asks for no secret, and for the token endpoint only where a token is exchanged', async () => {
    expect(await readTokenWarnings([SPRING_BOOT], buildCallingSpec())).toEqual([expect.stringContaining(' only with AUTH_CLIENT_SECRET, AUTH_TOKEN_URL, which')]);
    expect(await readTokenWarnings(PLUGINS, buildCallingSpec())).toEqual([expect.stringContaining(' only with AUTH_TOKEN_URL, which')]);
    for (const spec of [buildOpenSpec(), buildClientSpec(callByFunctionOnly)]) expect(await readTokenWarnings(PLUGINS, spec)).toEqual([]);
  });

  it('leaves no client secret behind, and no token at all in an app that calls for no user', async () => {
    const [checked, open, alone] = [await render(PLUGINS, buildCallingSpec()), await render(PLUGINS, buildOpenSpec()), await render(PLUGINS, buildClientSpec(callByFunctionOnly))];
    for (const each of [checked, open, alone]) expect(each.list().filter((path) => each.read(path)!.includes('AUTH_CLIENT_SECRET'))).toEqual([]);
    expect(checked.read(`${BILLING}/src/main/java/app/billingservice/clients/OrdersClient.java`)).toContain('@ClientRegistrationId("orders")');
    const clients = alone.list().filter((path) => path.startsWith(`${BILLING}/src/main/java/app/billingservice/clients/`));
    expect(clients.length).toBeGreaterThan(0);
    expect(clients.filter((path) => /oauth2|ClientRegistration|TokenConfiguration/.test(alone.read(path)!))).toEqual([]);
    const files = open.list().filter((path) => path.startsWith(`${BILLING}/`));
    expect(files.filter((path) => /oauth2|ClientRegistration|AUTH_/.test(open.read(path)!))).toEqual([]);
  });
});

/** The controller of `Billing Service` with handlers that call. */
const CONTROLLER = `package app.billingservice.web;

import app.billingservice.clients.OrdersClient;
import app.billingservice.model.Shipment;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class BillingServiceController {
  private final OrdersClient orders;

  BillingServiceController(OrdersClient orders) {
    this.orders = orders;
  }

  @PostMapping("/payments")
  Shipment pay() {
    orders.removeShipment("1");
    return orders.getShipment("one");
  }

  @PostMapping("/charges")
  Shipment charge() {
    return orders.getShipment("own");
  }
}
`;

// The build image of genara/spring-boot; without Docker, or before the image was pulled, these skip.
const IMAGE = SPRING_BOOT.manifest.contributes.runtime!.toolchain!.image!;
const docker = Bun.which('docker');
const hasImage = docker !== null && Bun.spawnSync([docker, 'image', 'inspect', IMAGE]).exitCode === 0;

describe.skipIf(!hasImage)('genara/spire in running Spring Boot apps', () => {
  // The name of this machine for a container.
  const HOST = 'host.docker.internal';
  const root = mkdtempSync(join(tmpdir(), 'spire-spring-'));
  const cluster = new Cluster();
  const containers: string[] = [];
  let store: MemoryStore;
  let orders: { base: string; container: string };

  const runDocker = (...args: string[]): { code: number | null; text: string } => {
    const result = Bun.spawnSync([docker!, ...args]);
    return { code: result.exitCode, text: `${result.stdout.toString()}${result.stderr.toString()}`.trim() };
  };
  const mount = (folder: string): string[] => ['--add-host', 'host.docker.internal:host-gateway', '-v', `${folder}:/src`, '-v', 'genara-spring-boot-test-m2:/root/.m2', '-w', '/src'];
  const build = async (name: string, from = store, logic: Record<string, string> = {}): Promise<string> => {
    const folder = mkdtempSync(join(root, 'app-'));
    writeApp(from, name, folder, logic);
    const run = Bun.spawn([docker!, 'run', '--rm', ...mount(folder), IMAGE, 'mvn', '-B', '-ntp', '-q', 'package'], { stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(run.stdout).text();
    if ((await run.exited) !== 0) throw new Error(output);
    return folder;
  };
  /** Starts a built app with its certificate in a folder of the container, where the helper of a pod writes it as well. */
  const start = async (folder: string, env: Record<string, string>, certificate?: string) => {
    const settings = Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
    const certificates = certificate === undefined ? [] : ['-v', `${certificate}:/issued:ro`];
    const command = `mkdir -p /certs/spiffe && { [ ! -d /issued ] || cp /issued/*.pem /certs/spiffe; } && exec timeout 20m java -jar target/app.jar`;
    const started = runDocker('run', '-d', '-p', '127.0.0.1::8080', ...settings, ...certificates, ...mount(folder), IMAGE, 'sh', '-c', command);
    if (started.code !== 0) throw new Error(started.text);
    containers.push(started.text);
    const port = runDocker('port', started.text, '8080').text.split(':').pop()!;
    const base = `${env.SPIFFE_MTLS === 'off' ? 'http' : 'https'}://localhost:${port}`;
    for (let i = 0; i < 200 && !(await callApp(`${base}/v3/api-docs`, cluster.authority).then(() => true, () => false)); i++) {
      if (runDocker('inspect', '-f', '{{.State.Running}}', started.text).text !== 'true') throw new Error(runDocker('logs', started.text).text);
      await Bun.sleep(200);
    }
    return { base, container: started.text };
  };
  let app: string;

  beforeAll(async () => {
    await cluster.start(HOST);
    store = await render(PLUGINS, buildAccessSpec());
    app = await build('orders');
    orders = await start(app, { ...cluster.env, SPRING_SSL_BUNDLE_WATCH_FILE_QUIET_PERIOD: '300ms' }, cluster.find('orders'));
  }, 600_000);

  afterAll(() => {
    if (containers.length > 0) runDocker('rm', '-f', ...containers);
    cluster.stop();
    rmSync(root, { recursive: true, force: true });
    // When its time is up Bun ends the Docker command, and the containers would run on.
  }, 60_000);

  it.each(CALLERS.map(([certificate, token, statuses]) => ({ name: nameCase(certificate, token), certificate, token, statuses })))('$name', async ({ certificate, token, statuses }) => {
    expect(await cluster.readStatuses(orders.base, certificate, token)).toEqual(nameStatuses(statuses));
  });

  it('takes a renewed certificate over while it runs', async () => {
    const serial = await cluster.readSerial(orders.base);
    cluster.issue('orders');
    expect(runDocker('exec', orders.container, 'sh', '-c', 'cp /issued/*.pem /certs/spiffe').code).toBe(0);
    expect(await cluster.awaitRenewal(orders.base, serial)).not.toBe(serial);
    expect(await cluster.readStatuses(orders.base, 'billing-service', undefined)).toEqual(nameStatuses([200, 403, 200, 403]));
  }, 30_000);

  it('does not start without a certificate, and serves HTTP with SPIFFE_MTLS=off', async () => {
    expect(start(app, cluster.env)).rejects.toThrow('/certs/spiffe');
    const open = await start(app, { ...cluster.env, SPIFFE_MTLS: 'off' });
    expect((await callApp(`${open.base}/orders`, cluster.authority)).status).toBe(401);
  }, 90_000);

  describe.each([
    ['checks its callers', buildCallingSpec, true],
    ['checks nobody', buildOpenSpec, false],
  ] as const)('in an app that %s and calls others', (_, buildSpec, isChecked) => {
    const callee = new Callee(cluster);
    let caller: Caller;

    beforeAll(async () => {
      const from = await render(PLUGINS, buildSpec());
      const service = 'src/main/java/app/billingservice/service/BillingServiceService.java';
      // The function calls endpoints the model gives it no values for: javac asks for them.
      const filled = from.read(`${BILLING}/${service}`)!.replace('.listShipments();', '.listShipments(null);').replace('.removeShipment();', '.removeShipment("1");');
      const folder = await build('Billing Service', from, { 'src/main/java/app/billingservice/web/BillingServiceController.java': CONTROLLER, [service]: filled });
      await callee.start();
      const issue = () => cluster.issue('billing-service');
      const env = { ...(isChecked ? cluster.env : {}), ...callee.buildEnv(HOST), SPRING_SSL_BUNDLE_WATCH_FILE_QUIET_PERIOD: '300ms' };
      const { base, container } = await start(folder, env, issue());
      caller = { base, cluster, callee, renew: () => (issue(), void runDocker('exec', container, 'sh', '-c', 'cp /issued/*.pem /certs/spiffe')) };
    }, 300_000);

    afterAll(() => callee.stop());

    if (isChecked) testCalls(() => caller, 'exchanged');
    else testRenewal(() => caller);
  });

  it('serves HTTPS in an app that checks no callers', async () => {
    const catalog = await start(await build('catalog'), {}, cluster.find('catalog'));
    expect((await callApp(`${catalog.base}/browse`, cluster.authority)).status).toBe(200);
  }, 300_000);
});
