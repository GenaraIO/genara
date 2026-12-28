import { describe, expect, it } from 'bun:test';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import springManifestJson from '../../spring-boot/plugin.json';
import springModule from '../../spring-boot/src/apply';
import { buildTypeName } from '../../spring-boot/src/java';
import { hasImage } from '../../spring-boot/tests/running-app';
import { buildRecordName } from '../src/spring-boot-files';
import { runDocker } from './broker';
import { buildSpec, buildStack, load, type Spec } from './events-spec';
import { testRunningApps } from './running-apps';

const plugins = [{ manifest: load(springManifestJson), module: springModule }];

const render = async (specData?: Spec): Promise<MemoryStore> => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(plugins, specData ?? buildSpec()));
  expect(result.errors).toEqual([]);
  expect(Object.values(result.reports).flatMap(({ log }) => log).filter((line) => line.includes('genara/nats'))).toEqual([]);
  return store;
};

const readSource = (store: MemoryStore, service: string, file: string): string | null => store.read(`services/${service}/src/main/java/app/${service}/${file}`);

describe('genara/nats for Spring Boot', () => {
  it('writes a method per event an app sends and how one reads them, each where it is needed', async () => {
    const store = await render();
    expect(readSource(store, 'shop', 'nats/NatsPublisher.java')).toContain('  public void sendOrderPlaced(Order payload) {\n    send("order.placed", payload);\n  }\n');
    expect(readSource(store, 'shop', 'nats/NatsReader.java')).toBeNull();
    expect(readSource(store, 'audit', 'nats/NatsReader.java')).toContain('class NatsReader implements SmartLifecycle {');
    expect(readSource(store, 'audit', 'nats/NatsHandlers.java')).toContain('  @NatsListener("order.placed")\n  void onOrderPlaced(@Payload @Valid Order payload) {\n');
    for (const service of ['shop', 'audit']) {
      expect(readSource(store, service, 'nats/NatsStreams.java')).toContain('Map.entry("ORDER", StreamConfiguration.builder().name("ORDER").subjects("order.noted", "order.placed").build())');
      expect(store.read(`services/${service}/pom.xml`)!.split('<artifactId>jnats</artifactId>')).toHaveLength(2);
      expect(store.read(`services/${service}/.env-example`)).toContain('NATS_URL=nats://localhost:4222\n');
    }
  });

  it('keeps a record that is called like a class the code needs', async () => {
    const store = await render(buildSpec(undefined, (spec) => {
      spec.dataTypes['order']!.name = 'NatsStreams';
    }));
    const publisher = readSource(store, 'shop', 'nats/NatsPublisher.java')!;
    expect(publisher).toContain('  private final app.shop.nats.NatsStreams streams;\n');
    expect(publisher).toContain('public void sendOrderPlaced(NatsStreams payload) {');
  });

  it('names a record as genara/spring-boot does', () => {
    for (const name of ['Order', 'order item', 'HTTPServer', 'x-id 2', '2fa code', 'größe', 'Привет', 'class', 'orderID']) expect(buildRecordName(name)).toBe(buildTypeName(name));
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack(plugins, buildSpec()));
  });
});

const IMAGE = springManifestJson.contributes.runtime.toolchain.image;

// What stands in the methods of `audit`: the calls the events make, one that fails twice and one that takes its time.
const FILL: [head: string, body: string][] = [
  ['  public void record_(Order input) {\n', `    System.out.println("GOT record " + input.id());
    if (input.id().equals("flaky") && ++tries < 3) throw new IllegalStateException("not yet: secret words");
    if (input.id().equals("slow")) {
      try {
        Thread.sleep(2000);
      } catch (InterruptedException error) {
        throw new IllegalStateException(error);
      }
      System.out.println("GOT slow end");
    }
`],
  ['  public void recordAgain(Order input) {\n', '    System.out.println("GOT again " + input.id());\n'],
  ['  public void readNote(String input) {\n', '    System.out.println("GOT note " + input);\n'],
  ['  public void close() {\n', '    System.out.println("GOT close");\n'],
];

testRunningApps('Spring Boot', hasImage, {
  // Docker mounts the real folder, and /var is a link on a Mac.
  parent: realpathSync(tmpdir()),
  host: 'host.docker.internal',
  render,
  fill(path, source) {
    // What the model has no value for.
    if (path.endsWith('ShopController.java')) return source.replace('sendOrderNoted()', 'sendOrderNoted(body.id())');
    if (path.endsWith('ShopService.java')) return source.replace('updateThing(UpdateThingInput input) {\n', '$&    return null;\n');
    if (!path.endsWith('AuditService.java')) return source;
    return FILL.reduce((text, [head, body]) => text.replace(head, () => `${head}${body}`), source).replace('public class AuditService {\n', '$&  private int tries;\n');
  },
  async start(folder, env) {
    const mounts = ['--add-host', 'host.docker.internal:host-gateway', '-v', `${folder}:/src`, '-v', 'genara-spring-boot-test-m2:/root/.m2', '-w', '/src', IMAGE];
    const build = Bun.spawn(['docker', 'run', '--rm', ...mounts, 'mvn', '-B', '-ntp', '-q', 'package'], { stdout: 'pipe', stderr: 'pipe' });
    if ((await build.exited) !== 0) throw new Error(await new Response(build.stdout).text());
    const container = runDocker(['run', '-d', '-p', '127.0.0.1::8080', ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]), ...mounts, 'java', '-jar', 'target/app.jar']);
    let last = '';
    const readLog = (): string => {
      const { stdout, stderr, exitCode } = Bun.spawnSync(['docker', 'logs', container]);
      if (exitCode === 0) last = `${stdout.toString()}\n${stderr.toString()}`;
      return last;
    };
    const base = `http://${runDocker(['port', container, '8080'])}`;
    // Any answer will do: it comes from the service.
    for (let i = 0; i < 300 && !(await fetch(base).then(() => true, () => false)); i++) {
      if (runDocker(['inspect', '-f', '{{.State.Running}}', container]) !== 'true') throw new Error(readLog());
      await Bun.sleep(200);
    }
    return {
      base,
      readLog,
      stop: async () => {
        // The event in work may take longer than the ten seconds Docker gives.
        await Bun.spawn(['docker', 'stop', '-t', '40', container], { stdout: 'ignore', stderr: 'ignore' }).exited;
        readLog();
        Bun.spawnSync(['docker', 'rm', '-f', container]);
      },
    };
  },
});
