import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { type PluginContext, parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, ep, ev, fn, runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import { buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import springManifestJson from '../../spring-boot/plugin.json';
import springModule from '../../spring-boot/src/apply';
import { buildTypeName } from '../../spring-boot/src/java';
import { type App, hasImage, readLog, startApp, stopApp } from '../../spring-boot/tests/running-app';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildRecordName } from '../src/spring-boot-files';

type Spec = PluginContext['specData'];

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const day = (count: number) => ({ createdAt: new Date(Date.UTC(2026, 0, count)), updatedAt: new Date(Date.UTC(2026, 0, count)) });

/**
 * `shop` sends an order from a route, `audit` hands it to a function and a route and sends on a text. Two events are
 * called `order.placed`; `note.written` has a text and `shop.closed` nothing the model describes.
 */
const SPEC = buildCallsSpec(
  [
    [ep('placeOrder'), ev('placed')], [ep('placeOrder'), ev('note')], [ev('placed'), fn('record')], [ev('placed'), ep('writeLog')], [ev('again'), fn('recordAgain')],
    [ev('note'), fn('readNote')], [ev('closed'), fn('close')], [ep('patchOrder'), fn('update')], [fn('update'), ep('getOrder')], [ep('getOrder'), ev('note')],
    [ep('open'), ev('opened')], [ev('opened'), fn('notify')], [ep('pay'), ev('paid')], [ev('paid'), fn('pay')],
  ],
  (spec) => {
    const add = (id: string, count: number, extra: object) => (spec.functions[id] = { ...day(count), id, name: id, description: '', serviceId: 'audit', ...extra } as Spec['functions'][string]);
    add('recordAgain', 3, { inputDataTypeId: 'order' });
    add('readNote', 4, { inputDataTypeId: 'dt-string' });
    add('close', 5, {});
    const event = (id: string, count: number, name: string, extra: object = {}) => (spec.events[id] = { ...day(count), id, name, ...extra } as Spec['events'][string]);
    event('again', 2, 'order.placed', { payloadDataTypeId: 'order' });
    event('note', 3, 'note.written', { payloadDataTypeId: 'dt-string' });
    event('closed', 4, 'shop.closed');
    // Records named like classes the code imports.
    for (const [id, name] of [['component', 'Component'], ['payload', 'Payload']] as const) {
      spec.dataTypes[id] = { ...day(1), id, name, isPredefined: false } as Spec['dataTypes'][string];
      spec.fields[`${id}-id`] = { ...day(1), id: `${id}-id`, name: 'id', parentDataTypeId: id, dataTypeId: 'dt-string', isRequired: true } as Spec['fields'][string];
    }
    event('opened', 5, 'shop.opened', { payloadDataTypeId: 'component' });
    event('paid', 6, 'shop.paid', { payloadDataTypeId: 'payload' });
    add('notify', 6, { inputDataTypeId: 'component' });
    add('pay', 7, { inputDataTypeId: 'payload' });
    for (const [id, bodyDatatypeId] of [['open', 'component'], ['pay', 'payload']] as const) spec.endpoints[id] = { ...day(1), id, name: id, method: 'POST', path: `/${id}`, serviceId: 'shop', bodyDatatypeId } as Spec['endpoints'][string];
    // A field with a rule, and one that may be missing.
    spec.fields['order-id'] = { ...spec.fields['order-id']!, constraints: { maxLength: 5 } } as Spec['fields'][string];
    spec.fields['order-remark'] = { ...spec.fields['order-id']!, id: 'order-remark', name: 'remark', isRequired: false } as Spec['fields'][string];
  },
);

const buildStack = (specData: Spec = SPEC): StackInput => ({
  plugins: [{ manifest: load(springManifestJson), module: springModule }, { manifest: load(manifestJson), module }],
  services: Object.keys(specData.services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

const render = async (specData?: Spec) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
};

const readSource = (store: MemoryStore, service: string, file: string): string | null => store.read(`services/${service}/src/main/java/app/${service}/${file}`);

describe('genara/kafka for Spring Boot', () => {
  it('writes a method per event an app sends and how one reads them, each where it is needed', async () => {
    const { store, log } = await render();
    const publisher = readSource(store, 'shop', 'kafka/KafkaPublisher.java')!;
    expect(publisher).toContain('  public void sendOrderPlaced(Order payload) {\n    sendOrderPlaced(payload, null);\n  }\n');
    expect(publisher).toContain('  public void sendNoteWritten(String payload, String key) {\n    send("note.written", key, payload);\n  }\n');
    expect(readSource(store, 'shop', 'kafka/KafkaConfiguration.java')).toBeNull();
    expect(readSource(store, 'audit', 'kafka/KafkaPublisher.java')).toBeNull();
    expect(readSource(store, 'audit', 'kafka/KafkaConfiguration.java')).toContain('new JacksonJsonMessageConverter(');
    for (const service of ['shop', 'audit']) {
      expect(store.read(`services/${service}/pom.xml`)!.split('spring-boot-starter-kafka')).toHaveLength(2);
      expect(store.read(`services/${service}/src/main/resources/application.yml`)).toContain('  kafka:\n    bootstrap-servers: ${KAFKA_BROKERS:localhost:9092}\n');
      expect(store.read(`services/${service}/.env-example`)).toContain('KAFKA_BROKERS=');
    }
    expect(log.filter((line) => line.includes('genara/kafka'))).toEqual([]);
  });

  it('is called by the routes, and hands each event to the methods of the model', async () => {
    const { store } = await render();
    expect(readSource(store, 'shop', 'web/ShopController.java')).toContain('    kafkaPublisher.sendNoteWritten();\n    kafkaPublisher.sendOrderPlaced(body);\n');
    const handlers = readSource(store, 'audit', 'kafka/KafkaHandlers.java')!;
    expect(handlers).toContain('  @KafkaListener(topics = "order.placed")\n  void onOrderPlaced(@org.springframework.messaging.handler.annotation.Payload @Valid Order payload) {\n    auditController.writeLog(payload);\n    auditService.record_(payload);\n  }\n');
    expect(handlers).toContain('  @KafkaListener(topics = "order.placed", groupId = "${spring.kafka.consumer.group-id}-2")\n  void onOrderPlaced2(@org.springframework.messaging.handler.annotation.Payload @Valid Order payload) {\n    auditService.recordAgain(payload);\n  }\n');
    expect(handlers).toContain('  void onNoteWritten(String payload) {\n    auditService.readNote(payload);\n  }\n');
    expect(handlers).toContain('  void onShopClosed() {\n    auditService.close();\n  }\n');
  });

  it('keeps a record that is called like a class the code needs', async () => {
    const { store } = await render();
    const publisher = readSource(store, 'shop', 'kafka/KafkaPublisher.java')!;
    expect(publisher).toContain('\n@org.springframework.stereotype.Component\npublic class');
    expect(publisher).toContain('public void sendShopOpened(Component payload) {');
    expect(readSource(store, 'audit', 'kafka/KafkaHandlers.java')).toContain('void onShopPaid(@org.springframework.messaging.handler.annotation.Payload @Valid Payload payload) {');
  });

  it('names a record as genara/spring-boot does', () => {
    for (const name of ['Order', 'order item', 'HTTPServer', 'x-id 2', '2fa code', 'größe', 'Привет', 'class', 'orderID']) expect(buildRecordName(name)).toBe(buildTypeName(name));
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack());
  });
});

const BROKER = 'apache/kafka:4.1.0';
const docker = Bun.which('docker');
const runDocker = (args: string[], input = ''): string => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([docker!, ...args], { stdin: Buffer.from(input) });
  if (exitCode !== 0) throw new Error(`docker ${args.join(' ')}: ${stderr.toString()}${stdout.toString()}`);
  return stdout.toString().trim();
};
const hasBroker = docker !== null && Bun.spawnSync([docker, 'image', 'inspect', BROKER]).exitCode === 0;

/** A broker for apps in containers of their own, which reach it over the host. */
function startBroker(): { container: string; address: string } {
  const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } });
  const { port } = probe;
  probe.stop(true);
  const address = `host.docker.internal:${port}`;
  const settings = {
    NODE_ID: '1',
    PROCESS_ROLES: 'broker,controller',
    LISTENERS: `APPS://:9092,INSIDE://:19092,CONTROLLER://:9093`,
    ADVERTISED_LISTENERS: `APPS://${address},INSIDE://localhost:19092`,
    LISTENER_SECURITY_PROTOCOL_MAP: 'APPS:PLAINTEXT,INSIDE:PLAINTEXT,CONTROLLER:PLAINTEXT',
    INTER_BROKER_LISTENER_NAME: 'INSIDE',
    CONTROLLER_LISTENER_NAMES: 'CONTROLLER',
    CONTROLLER_QUORUM_VOTERS: '1@localhost:9093',
    OFFSETS_TOPIC_REPLICATION_FACTOR: '1',
    GROUP_INITIAL_REBALANCE_DELAY_MS: '0',
  };
  const container = runDocker(['run', '-d', '-p', `${port}:9092`, ...Object.entries(settings).flatMap(([key, value]) => ['-e', `KAFKA_${key}=${value}`]), BROKER]);
  return { container, address };
}

const BIN = '/opt/kafka/bin';

// What an event carries and no log may show.
const PRIVATE = 'Kx7Personal';

// What stands in the methods of `audit`: the calls the events make, and one that fails twice, as Spring itself does over an event it cannot read.
const fillAudit = (source: string): string =>
  source
    .replace('(Order input) {\n', '(Order input) {\n    System.out.println("GOT record " + input);\n    if (input.id().equals("flaky") && ++count == 1) throw new ClassCastException("try later");\n    if (input.id().equals("flaky") && count == 2) throw new org.springframework.kafka.support.converter.ConversionException("try later", new ClassCastException());\n')
    .replace('recordAgain(Order input) {\n', 'recordAgain(Order input) {\n    System.out.println("GOT again " + input.id());\n')
    .replace('readNote(String input) {\n', `readNote(String input) {\n    if (input.equals("${PRIVATE}")) throw new IllegalStateException("no " + input, new IllegalArgumentException(input));\n    System.out.println("GOT note " + input);\n`)
    .replace('close() {\n', 'close() {\n    System.out.println("GOT close");\n')
    .replace('public class AuditService {\n', 'public class AuditService {\n  private int count;\n\n')
    .replace('writeLog(@Valid @RequestBody Order body) {\n', 'writeLog(@Valid @RequestBody Order body) {\n    System.out.println("GOT log " + body.id());\n');

// What the model has no value for, and the answer of a function.
const fillShop = (source: string): string => source.replace('sendNoteWritten();', 'sendNoteWritten(body.id());').replace('getOrder(input.id());\n', 'getOrder(input.id());\n    return null;\n');

describe.skipIf(!hasImage || !hasBroker)('genara/kafka for Spring Boot in running apps', () => {
  let broker: ReturnType<typeof startBroker>;
  let shop: App;
  let audit: App;

  const listGot = (): string[] => readLog(audit).split('\n').flatMap((line) => (line.startsWith('GOT ') ? [line.slice(4)] : []));
  const waitFor = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 150 && !check(); i++) await Bun.sleep(200);
    if (!check()) throw new Error(readLog(audit).slice(-15000));
  };
  const place = (body: object): Promise<number> => fetch(`${shop.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(({ status }) => status);
  /** Sends each line as an event, with a key if one is given. */
  const sendRaw = (topic: string, lines: string, key?: string): string => {
    const keyed = key === undefined ? [] : ['--property', 'parse.key=true', '--property', 'key.separator=|'];
    const input = lines.split('\n').map((line) => `${key === undefined ? '' : `${key}|`}${line}\n`).join('');
    return runDocker(['exec', '-i', broker.container, `${BIN}/kafka-console-producer.sh`, '--bootstrap-server', 'localhost:19092', '--topic', topic, ...keyed], input);
  };

  beforeAll(async () => {
    broker = startBroker();
    for (let i = 0; i < 100 && !runDocker(['logs', broker.container]).includes('Kafka Server started'); i++) await Bun.sleep(200);
    for (const topic of ['order.placed', 'note.written', 'shop.closed', 'shop.opened', 'shop.paid']) runDocker(['exec', broker.container, `${BIN}/kafka-topics.sh`, '--bootstrap-server', 'localhost:19092', '--create', '--topic', topic]);
    const { store } = await render();
    const env = { KAFKA_BROKERS: broker.address };
    audit = await startApp(store, 'services/audit', env, (_path, source) => fillAudit(source));
    shop = await startApp(store, 'services/shop', env, (_path, source) => fillShop(source));
    // Without an offset a group starts at the end of a topic, so nothing may be sent before it has one: a listener each.
    // `[audit-2] … audit-2: partitions assigned: [order.placed-0]`: a group may deal them out more than once.
    await waitFor(() => new Set(readLog(audit).match(/\S+: partitions assigned: \[\S+\]/g)).size === 6);
  }, 600_000);

  afterAll(() => {
    stopApp(shop);
    stopApp(audit);
    if (broker) runDocker(['rm', '-f', '-v', broker.container]);
    // Bun ends the clean-up after five seconds otherwise, and the containers stay.
  }, 60_000);

  it('carries an event from a route of one app to every method the model connects it with', async () => {
    expect(await place({ id: 'a1', total: 2.5 })).toBe(200);
    await waitFor(() => listGot().length === 4);
    expect(listGot().sort()).toEqual(['again a1', 'log a1', 'note a1', 'record Order[id=a1, total=2.5, remark=null]']);
    const [sent] = runDocker(['exec', broker.container, `${BIN}/kafka-console-consumer.sh`, '--bootstrap-server', 'localhost:19092', '--topic', 'order.placed', '--from-beginning', '--max-messages', '1', '--property', 'print.headers=true']).split('\n');
    expect(sent).toBe('NO_HEADERS\t{"id":"a1","total":2.5}');
  }, 60_000);

  it('reads what another language sends, with a field it does not know, and an event without a type', async () => {
    sendRaw('order.placed', '{"id":"b2","total":1,"new":true}');
    sendRaw('shop.closed', '{"any":1}');
    await waitFor(() => listGot().includes('again b2') && listGot().includes('record Order[id=b2, total=1, remark=null]') && listGot().includes('close'));
  }, 60_000);

  it('starts the function that calls back into the controller', async () => {
    const response = await fetch(`${shop.base}/projects/p/orders/7`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(response.status).toBe(200);
    await waitFor(() => listGot().includes('note 7'));
  }, 60_000);

  it('hands over an event again until the method takes it, whatever class its failures have', async () => {
    expect(await place({ id: 'flaky', total: 1 })).toBe(200);
    await waitFor(() => listGot().filter((line) => line.startsWith('record Order[id=flaky')).length === 3);
    expect(readLog(audit)).toContain('Caused by: java.lang.Exception: java.lang.ClassCastException');
    expect(readLog(audit)).toContain('Caused by: java.lang.Exception: org.springframework.kafka.support.converter.ConversionException');
    expect(readLog(audit)).not.toContain('Left out');
    expect(readLog(audit)).toContain('.AuditService.record_(');
    expect(readLog(audit)).not.toContain('try later');
  }, 60_000);

  it('logs an event that can never be read once, and reads on behind it', async () => {
    const good = (id: string): string => `{"id":"${id}","total":1}`;
    const bad = [
      [`{"id":${PRIVATE}}`, 'tools.jackson.core.exc.StreamReadException'],
      [`{"id":"w","total":"${PRIVATE}"}`, 'InvalidFormatException [total]'],
      [`{"total":1,"other":"${PRIVATE}"}`, 'MethodArgumentNotValidException [id: NotNull]'],
      [good(PRIVATE), 'MethodArgumentNotValidException [id: Size]'],
      ['null', 'MethodArgumentNotValidException []'],
    ] as const;
    const before = readLog(audit).length;
    sendRaw('order.placed', bad.flatMap(([line], index) => [line, good(`ok${index}`)]).join('\n'), PRIVATE);
    const arrived = bad.map((_, index) => `ok${index}`);
    await waitFor(() => listGot().includes('again ok4') && listGot().includes('record Order[id=ok4, total=1, remark=null]'));
    expect(listGot().flatMap((line) => (line.startsWith('again ok') ? [line.slice(6)] : []))).toEqual(arrived);
    // Two listeners read the topic, each in a group of its own.
    const errors = readLog(audit).slice(before).split('\n').filter((line) => line.includes(' ERROR '));
    for (const [, kind] of bad) expect(errors.filter((line) => line.includes(' : Left out order.placed-0@') && line.endsWith(kind))).toHaveLength(2);
    expect(errors).toHaveLength(bad.length * 2);
  }, 60_000);

  it('does not read an event that was left out again after a restart', async () => {
    const countLeftOut = (): number => readLog(audit).split(' : Left out ').length - 1;
    // The last one of its topic, so nothing behind it moves the group on.
    sendRaw('shop.opened', `{"id":${PRIVATE}}`);
    await waitFor(() => countLeftOut() === 11);
    const before = readLog(audit).length;
    runDocker(['restart', audit.container]);
    await waitFor(() => new Set(readLog(audit).slice(before).match(/\S+: partitions assigned: \[\S+\]/g)).size === 6); // as above
    sendRaw('order.placed', '{"id":"new","total":1}');
    sendRaw('shop.opened', `{"id":${PRIVATE}}`);
    await waitFor(() => listGot().includes('again new') && listGot().includes('log new') && countLeftOut() === 12);
    expect(listGot().filter((line) => line.startsWith('again ok'))).toHaveLength(5);
    expect(readLog(audit).slice(before).split('\n').filter((line) => line.includes(' ERROR '))).toHaveLength(1);
  }, 240_000);

  it('names a handler that fails each time, and never what an event carries', async () => {
    sendRaw('note.written', `"${PRIVATE}"`, PRIVATE);
    await waitFor(() => readLog(audit).includes(' : Attempt 3 to read note.written-0@'));
    expect(readLog(audit)).toContain('.AuditService.readNote(');
    expect(readLog(audit)).not.toContain(PRIVATE);
  }, 60_000);

  it('says that an event could not be sent, and not what it carries', async () => {
    // More than Kafka takes in one message.
    const response = await fetch(`${shop.base}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: PRIVATE.repeat(100_000) }) });
    expect(response.status).toBe(500);
    expect(readLog(shop)).toContain('Exception thrown when sending a message to topic shop.opened');
    expect(readLog(shop)).not.toContain(PRIVATE);
  }, 60_000);
});
