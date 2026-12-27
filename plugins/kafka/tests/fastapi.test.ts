import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { type PluginContext, parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, connectionsOf, ep, ev, fn, runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import fastapiManifestJson from '../../fastapi/plugin.json';
import fastapiModule from '../../fastapi/src/apply';
import { findPython, runRuff } from '../../fastapi/tests/python';
import { addFunction, buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import { buildClientSpec } from '../../nestjs/tests/client-fixture';
import pydanticManifestJson from '../../pydantic/plugin.json';
import pydanticModule from '../../pydantic/src/apply';
import manifestJson from '../plugin.json';
import module from '../src/apply';

type Spec = PluginContext['specData'];
type Pairs = Parameters<typeof buildCallsSpec>[0];

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const day = (count: number) => ({ createdAt: new Date(Date.UTC(2026, 0, count)), updatedAt: new Date(Date.UTC(2026, 0, count)) });

const PAIRS: Pairs = [
  [ep('placeOrder'), ev('placed')], [ep('placeOrder'), ev('note')], [ep('getOrder'), ev('closed')], [ev('placed'), fn('record')], [ev('placed'), ep('writeLog')],
  [ev('again'), fn('recordAgain')], [ev('note'), fn('readNote')], [ev('closed'), fn('close')], [fn('readNote'), ev('closed')],
];

/**
 * `shop` sends from its routes, `audit` hands the events to functions and a route and sends one on. Two events are called
 * `order.placed`; `note.written` has a text and `shop.closed` nothing the model describes.
 */
const buildSpec = (pairs = PAIRS, change: (spec: Spec) => void = () => undefined): Spec =>
  buildCallsSpec(pairs, (spec) => {
    const add = (id: string, count: number, extra: object) => (spec.functions[id] = { ...day(count), id, name: id, description: '', serviceId: 'audit', ...extra } as Spec['functions'][string]);
    add('recordAgain', 3, { inputDataTypeId: 'order' });
    add('readNote', 4, { inputDataTypeId: 'dt-string' });
    add('close', 5, {});
    const event = (id: string, count: number, name: string, extra: object = {}) => (spec.events[id] = { ...day(count), id, name, ...extra } as Spec['events'][string]);
    event('again', 2, 'order.placed', { payloadDataTypeId: 'order' });
    event('note', 3, 'note.written', { payloadDataTypeId: 'dt-string' });
    event('closed', 4, 'shop.closed');
    spec.fields['order-id'] = { ...spec.fields['order-id']!, constraints: { maxLength: 12 } } as Spec['fields'][string];
    change(spec);
  });

/** `Billing Service` hands an event to a function that calls another service. */
const buildCaller = (isChecked: boolean): Spec =>
  buildClientSpec((spec) => {
    spec.events = { sent: { ...day(1), id: 'sent', name: 'shipment.sent', payloadDataTypeId: 'dt-shipment' } } as unknown as Spec['events'];
    addFunction(spec, 'settle', 3, 'settle', 'billing', { inputDataTypeId: 'dt-shipment' });
    const added = Object.entries(connectionsOf([ev('sent'), fn('settle')], [fn('settle'), ep('getShipment')])).map(([id, entry]) => [`added-${id}`, { ...entry, id: `added-${id}` }]);
    // Without its route for signed-in callers the service checks nobody.
    spec.connections = { ...Object.fromEntries(Object.entries(spec.connections).filter(([, { to }]) => isChecked || to.id !== 'pay')), ...Object.fromEntries(added) };
  }) as Spec;

const buildStack = (specData: Spec): StackInput => ({
  plugins: [{ manifest: load(pydanticManifestJson), module: pydanticModule }, { manifest: load(fastapiManifestJson), module: fastapiModule }, { manifest: load(manifestJson), module }],
  services: Object.keys(specData.services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

const render = async (specData = buildSpec()) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

const root = mkdtempSync(join(tmpdir(), 'kafka-fastapi-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (store: MemoryStore, folder: string): string => {
  for (const path of store.list()) {
    const target = join(root, folder, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, store.read(path)!);
  }
  return join(root, folder);
};

describe('genara/kafka for FastAPI', () => {
  it('writes a method per event an app sends and a consumer only where one arrives', async () => {
    const { store, log } = await render();
    const shop = store.read('services/shop/app/kafka.py')!;
    expect(shop).toContain('    async def send_order_placed(self, payload: Order, key: str | None = None) -> None:\n');
    expect(shop).toContain('    async def send_note_written(self, payload: str, key: str | None = None) -> None:\n');
    expect(shop).toContain('    async def send_shop_closed(self, payload: Any = None, key: str | None = None) -> None:\n');
    expect(shop).not.toContain('class EventConsumer');
    expect(store.read('services/shop/app/consumers.py')).toBeNull();
    expect(store.read('services/shop/app/main.py')).not.toContain('consume_events');
    const audit = store.read('services/audit/app/kafka.py')!;
    expect(audit).toContain('class EventConsumer');
    expect(audit).not.toContain('send_order_placed');
    expect(store.read('services/audit/app/main.py')).toContain('dependencies=[Depends(consume_events, scope="lifespan")]');
    for (const service of ['shop', 'audit']) {
      expect(store.read(`services/${service}/requirements.txt`)!.split('aiokafka>=0.15,<1')).toHaveLength(2);
      expect(store.read(`services/${service}/.env-example`)).toContain('KAFKA_BROKERS=localhost:9092\n');
      expect(store.read(`services/${service}/app/config.py`)).toContain('validation_alias="KAFKA_GROUP_ID"');
      expect(log).toContain(`warn: ${service}: starts only with KAFKA_BROKERS, KAFKA_CLIENT_ID, KAFKA_GROUP_ID, KAFKA_SSL, which the model does not have`);
    }
  });

  it('is called by the methods of the model, and hands each event to them', async () => {
    const { store } = await render();
    expect(store.read('services/shop/app/routes.py')).toContain('    await kafka.send_note_written()\n    await kafka.send_order_placed(body)\n');
    const consumers = store.read('services/audit/app/consumers.py')!;
    expect(consumers).toContain('    functions = Functions(kafka=kafka)\n');
    expect(consumers).toContain('        """Receives order.placed."""\n        await write_log(body=payload)\n        await functions.record(payload)\n');
    expect(consumers).toContain('    async def handle_order_placed_2(payload: Order) -> None:\n        """Receives order.placed."""\n        await functions.record_again(payload)\n');
    expect(consumers).toContain('    async def handle_note_written(payload: str) -> None:\n        """Receives note.written."""\n        await functions.read_note(payload)\n');
    expect(consumers).toContain('    async def handle_shop_closed(payload: Any) -> None:\n        """Receives shop.closed."""\n        await functions.close()\n');
  });

  it('names a method as the call does when two events share a name, and renames none for a newcomer', async () => {
    const pairs: Pairs = [...PAIRS, [ep('patchOrder'), ev('again')]];
    const { store } = await render(buildSpec(pairs));
    expect(store.read('services/shop/app/kafka.py')).toContain('async def send_order_placed_2(');
    expect(store.read('services/shop/app/routes.py')).toContain('await kafka.send_order_placed_2(');
  });

  it('writes nothing for an app without events', async () => {
    const { store, log } = await render(buildSpec([]));
    expect(store.list().filter((path) => path.endsWith('/kafka.py') || path.endsWith('/consumers.py'))).toEqual([]);
    expect(store.read('services/shop/app/config.py') ?? '').not.toContain('KAFKA');
    expect(log).not.toContain('KAFKA');
  });

  it('serves an app that has events and no routes', async () => {
    const { store } = await render(buildSpec([[ep('placeOrder'), ev('placed')], [ev('placed'), fn('record')]], (spec) => void delete spec.endpoints['writeLog']));
    expect(store.read('services/audit/app/consumers.py')).toContain('await functions.record(payload)');
  });

  it('builds what a method needs to call another service, with the tokens of the app: no caller stands behind an event', async () => {
    const readConsumers = async (isChecked: boolean) => (await render(buildCaller(isChecked))).store.read('services/Billing Service/app/consumers.py')!;
    const checked = await readConsumers(true);
    expect(checked).toContain('issuer: Annotated[TokenIssuer, Depends(open_token_issuer, scope="lifespan")]');
    expect(checked).toContain('    tokens = ServiceTokens(issuer, None)\n    orders = OrdersClient(http, tokens)\n    functions = Functions(orders=orders)\n');
    const unchecked = await readConsumers(false);
    expect(unchecked).toContain('tokens: Annotated[ServiceTokens, Depends(scope="lifespan")]');
    expect(unchecked).toContain('    orders = OrdersClient(http, tokens)\n    functions = Functions(orders=orders)\n');
  });

  it('hides the path of a call to another service in the log of a failed event, and the answer', async () => {
    const { store } = await render(buildCaller(true));
    const folder = write(store, 'failures');
    expect(runRuff(join(folder, 'services/Billing Service/app/kafka.py'))).toBe('clean');
    const python = findPython(['fastapi[standard]>=0.166,<1', 'aiokafka>=0.15,<1', 'pydantic-settings>=2.6,<3', 'httpx2>=2.0,<3', 'authlib>=1.10,<2', 'pyjwt[crypto]>=2.14,<3'], ['fastapi', 'aiokafka', 'pydantic_settings', 'httpx2', 'authlib', 'jwt']);
    const script = `from app.kafka import _format_failure
from app.schemas import Shipment
from app.service_clients.service_client import ServiceCallError
try:
    try:
        Shipment.model_validate({"orderId": ["SEC" + "RET"]})
    except ValueError as error:
        raise ServiceCallError("orders", "409 to GET /shipments/SEC" + "RET", 409) from error
except ServiceCallError as error:
    error.add_note("the place")
    try:
        raise error from error
    except ServiceCallError as again:
        print(_format_failure(ExceptionGroup("several", [again, KeyError("theirs")]), set()))
`;
    const result = Bun.spawnSync([...python, '-c', script], { cwd: join(folder, 'services/Billing Service') });
    expect(result.stderr.toString()).not.toContain('Traceback');
    const text = result.stdout.toString();
    expect(text).toContain('ServiceCallError: orders: answered 409\nthe place\n');
    expect(text).toContain("KeyError: 'theirs'\n");
    expect(text).toContain('ExceptionGroup: several (2 sub-exceptions)\n');
    expect(text).not.toContain('SECRET');
  }, 60_000);

  it('is written as ruff formats it', async () => {
    const { store } = await render();
    const folder = write(store, 'ruff');
    for (const path of store.list().filter((file) => file.endsWith('.py'))) expect(`${path} ${runRuff(join(folder, path))}`).toBe(`${path} clean`);
  }, 60_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack(buildSpec()));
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

const findPort = (): number => {
  const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } });
  const { port } = probe;
  probe.stop(true);
  return port;
};

const BIN = '/opt/kafka/bin';

// What stands in the methods of `audit`: the calls the events make, one that fails twice, one that takes its time and
// one that reads the answer of another service, which does not fit the first time.
const FILL: Record<string, string> = {
  record: `print("GOT record", data, flush=True)
        self.count = getattr(self, "count", 0) + (data.id in ("flaky", "inner"))
        if data.id == "flaky" and self.count < 3:
            raise RuntimeError("not yet")
        if data.id == "inner" and self.count < 5:
            Order.model_validate({"id": "-".join(["SECRET", "answer"]), "total": "-".join(["SECRET", "total"])})
        if data.id == "slow":
            import asyncio
            await asyncio.sleep(2)
            print("GOT slow end", flush=True)`,
  record_again: 'print("GOT again", data.id, flush=True)',
  read_note: 'print("GOT note", data, flush=True)',
  close: 'print("GOT close", flush=True)',
};

type Running = { process: Bun.Subprocess; base: string; log: string };

describe.skipIf(!hasBroker)('genara/kafka for FastAPI in running apps', () => {
  const python = findPython(['fastapi[standard]>=0.166,<1', 'aiokafka>=0.15,<1', 'pydantic-settings>=2.6,<3'], ['fastapi', 'uvicorn', 'aiokafka', 'pydantic_settings']);
  let broker: string | undefined;
  let brokers: string;
  let folder: string;
  let shop: Running;
  let audit: Running;
  let producer: Bun.Subprocess<'pipe', 'ignore', 'ignore'>;

  const readLog = ({ log }: Running): string => readFileSync(log, 'utf8');
  const listGot = (): string[] => readLog(audit).split('\n').flatMap((line) => (line.startsWith('GOT ') ? [line.slice(4)] : []));
  const waitFor = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 500 && !check(); i++) await Bun.sleep(200);
    if (!check()) throw new Error(readLog(audit).slice(-15000));
  };
  const startService = async (service: string, run: number): Promise<Running> => {
    const port = findPort();
    const log = join(root, `${service}-${run}.log`);
    const env = { ...process.env, PORT: `${port}`, KAFKA_BROKERS: brokers, KAFKA_CLIENT_ID: service, KAFKA_GROUP_ID: service, KAFKA_SSL: 'false' };
    const running = { process: Bun.spawn([...python, '-m', 'app.main'], { cwd: join(folder, 'services', service), env, stdin: 'ignore', stdout: Bun.file(log), stderr: Bun.file(`${log}.err`) }), base: `http://127.0.0.1:${port}`, log };
    for (let i = 0; i < 300 && running.process.exitCode === null && !(await fetch(running.base).then(() => true, () => false)); i++) await Bun.sleep(100);
    if (running.process.exitCode !== null) throw new Error(readFileSync(`${log}.err`, 'utf8'));
    return running;
  };
  const readErrors = (): string => readFileSync(`${audit.log}.err`, 'utf8');
  const place = (body: object): Promise<number> => fetch(`${shop.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(({ status }) => status);
  // One producer for many events: each start of it is a JVM. What stands before the bar is the key.
  const startProducer = (): void => {
    producer = Bun.spawn([docker!, 'exec', '-i', broker!, `${BIN}/kafka-console-producer.sh`, '--bootstrap-server', 'localhost:19092', '--topic', 'order.placed', '--property', 'parse.key=true', '--property', 'key.separator=|'], { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' });
  };
  const sendRaw = (value: string, key = 'none'): void => {
    producer.stdin.write(`${key}|${value}\n`);
    producer.stdin.flush();
  };
  const describeGroup = (): string => runDocker(['exec', broker!, `${BIN}/kafka-consumer-groups.sh`, '--bootstrap-server', 'localhost:19092', '--describe', '--group', 'audit']);

  beforeAll(async () => {
    const port = findPort();
    brokers = `localhost:${port}`;
    const settings = {
      NODE_ID: '1',
      PROCESS_ROLES: 'broker,controller',
      LISTENERS: 'APPS://:9092,INSIDE://:19092,CONTROLLER://:9093',
      ADVERTISED_LISTENERS: `APPS://${brokers},INSIDE://localhost:19092`,
      LISTENER_SECURITY_PROTOCOL_MAP: 'APPS:PLAINTEXT,INSIDE:PLAINTEXT,CONTROLLER:PLAINTEXT',
      INTER_BROKER_LISTENER_NAME: 'INSIDE',
      CONTROLLER_LISTENER_NAMES: 'CONTROLLER',
      CONTROLLER_QUORUM_VOTERS: '1@localhost:9093',
      OFFSETS_TOPIC_REPLICATION_FACTOR: '1',
      GROUP_INITIAL_REBALANCE_DELAY_MS: '0',
    };
    broker = runDocker(['run', '-d', '-p', `127.0.0.1:${port}:9092`, ...Object.entries(settings).flatMap(([key, value]) => ['-e', `KAFKA_${key}=${value}`]), BROKER]);
    for (let i = 0; i < 100 && !runDocker(['logs', broker]).includes('Kafka Server started'); i++) await Bun.sleep(200);
    for (const topic of ['order.placed', 'note.written', 'shop.closed']) runDocker(['exec', broker, `${BIN}/kafka-topics.sh`, '--bootstrap-server', 'localhost:19092', '--create', '--topic', topic]);

    startProducer();

    const { store } = await render();
    folder = write(store, 'running');
    const functions = join(folder, 'services/audit/app/functions.py');
    let source = readFileSync(functions, 'utf8');
    // The docstring of a method: its head up to the colon, then a line in three quotes.
    for (const [method, body] of Object.entries(FILL)) source = source.replace(new RegExp(`(async def ${method}\\(.*\\) -> .*:\n) +""".*"""`), (_text, head: string) => `${head}        ${body}`);
    writeFileSync(functions, source);
    const routes = join(folder, 'services/shop/app/routes.py');
    // What the model has no value for.
    writeFileSync(routes, readFileSync(routes, 'utf8').replace('send_note_written()', 'send_note_written(body.id)'));
    audit = await startService('audit', 1);
    shop = await startService('shop', 1);
    // Without an offset a group starts at the end of a topic, so nothing may be sent before it has its partitions.
    for (let i = 0; i < 100 && describeGroup().split('\n').filter((line) => line.startsWith('audit ') && line.includes('/')).length < 3; i++) await Bun.sleep(300);
  }, 400_000);

  afterAll(async () => {
    producer?.kill();
    for (const running of [shop, audit]) running?.process.kill();
    await Promise.all([shop?.process.exited, audit?.process.exited]);
    if (broker) runDocker(['rm', '-f', '-v', broker]);
  }, 120_000);

  it('carries an event from a route of one app to every method the model connects it with', async () => {
    expect(await place({ id: 'a1', total: 2.5 })).toBe(200);
    // The method that takes the note sends one on, which comes back to this app.
    await waitFor(() => listGot().length === 4);
    expect(listGot().sort()).toEqual(['again a1', 'close', 'note a1', "record id='a1' total=2.5"]);
    expect(runDocker(['exec', broker!, `${BIN}/kafka-console-consumer.sh`, '--bootstrap-server', 'localhost:19092', '--topic', 'order.placed', '--from-beginning', '--max-messages', '1', '--property', 'print.headers=true']).split('\n')[0]).toBe('NO_HEADERS\t{"id":"a1","total":2.5}');
  }, 200_000);

  it('reads what another language sends, with a field it does not know', async () => {
    sendRaw('{"id":"b2","total":1,"new":true}');
    await waitFor(() => listGot().includes("record id='b2' total=1.0"));
  }, 200_000);

  it('hands over an event again until the method takes it', async () => {
    expect(await place({ id: 'flaky', total: 1 })).toBe(200);
    await waitFor(() => listGot().filter((line) => line.startsWith("record id='flaky'")).length === 3);
    expect(readErrors()).toContain('RuntimeError: not yet\norder.placed, partition 0, offset 2');
    expect(readErrors().split('RuntimeError: not yet')).toHaveLength(3);
  }, 200_000);

  it('takes a ValidationError out of a method for one that may pass, and shows none of its values', async () => {
    expect(await place({ id: 'inner', total: 1 })).toBe(200);
    await waitFor(() => listGot().filter((line) => line.startsWith("record id='inner'")).length === 2);
    expect(readErrors()).toContain('ValidationError: id (string_too_long), total (float_parsing)\norder.placed, partition 0, offset 3');
    expect(readErrors()).toContain('comes again');
    expect(readErrors()).not.toContain('SECRET-');
  }, 200_000);

  it('goes on when the brokers were away', async () => {
    runDocker(['restart', broker!]);
    for (let i = 0; i < 100 && runDocker(['logs', broker!]).split('Kafka Server started').length < 3; i++) await Bun.sleep(200);
    // It runs in the container and ended with it.
    startProducer();
    sendRaw('{"id":"back","total":1}');
    await waitFor(() => listGot().includes('again back'));
  }, 200_000);

  it('finishes the event in work before it ends, and reads it no second time', async () => {
    expect(await place({ id: 'slow', total: 1 })).toBe(200);
    await waitFor(() => listGot().includes("record id='slow' total=1.0"));
    audit.process.kill();
    await audit.process.exited;
    expect(listGot().slice(-2)).toEqual(['slow end', 'again slow']);
    expect(readErrors()).toContain('Application shutdown complete.');
    audit = await startService('audit', 2);
    expect(await place({ id: 'next', total: 1 })).toBe(200);
    await waitFor(() => listGot().includes('again next'));
    expect(listGot().join('\n')).not.toContain('slow');
  }, 200_000);

  it('leaves out an event that cannot be read, says so once without its content, and goes on in the same partition', async () => {
    const bad = {
      json: ['{"id":"SECRET-1","total":', 'the message (json_invalid)'],
      type: ['{"id":"typed","total":"SECRET-2"}', 'total (float_parsing)'],
      field: ['{"id":"SECRET-3","SECRET-4":1}', 'total (missing)'],
      rule: ['{"id":"SECRET-5 is too long","total":1}', 'id (string_too_long)'],
    };
    for (const [name, [line]] of Object.entries(bad)) {
      // With a key, which belongs in no log either.
      sendRaw(line!, 'SECRET-key');
      sendRaw(`{"id":"after ${name}","total":1}`);
      await waitFor(() => listGot().includes(`again after ${name}`));
    }
    const said = readErrors().split('\n').filter((line) => line.includes('is left out'));
    // `order.placed, partition 0, offset 7: total (missing)` behind the text: what comes after the offset.
    expect(said.map((line) => /order\.placed, partition 0, offset \d+: (.*)$/.exec(line)?.[1])).toEqual(Object.values(bad).map(([, reason]) => reason!));
    expect(said.every((line) => line.startsWith('ERROR:'))).toBe(true);
    expect(readErrors()).not.toContain('comes again');
    expect(readErrors()).not.toContain('Traceback');
    expect(readErrors() + readLog(audit)).not.toContain('SECRET');
  }, 200_000);

  it('does not read them again after a restart', async () => {
    audit.process.kill();
    await audit.process.exited;
    audit = await startService('audit', 3);
    expect(await place({ id: 'last', total: 1 })).toBe(200);
    await waitFor(() => listGot().includes('again last'));
    expect(listGot().filter((line) => line.startsWith('again'))).toEqual(['again last']);
    expect(readErrors()).not.toContain('is left out');
  }, 200_000);

  it('does not start without its variables, and names them', () => {
    const env: Record<string, string | undefined> = { ...process.env, PORT: '0', KAFKA_BROKERS: '', KAFKA_CLIENT_ID: 'audit', KAFKA_GROUP_ID: 'audit' };
    delete env.KAFKA_SSL;
    const started = Bun.spawnSync([...python, '-m', 'app.main'], { cwd: join(folder, 'services/audit'), env, timeout: 30_000 });
    expect(started.exitCode).not.toBe(0);
    expect(started.stderr.toString()).toContain('Missing or empty environment variables: KAFKA_BROKERS, KAFKA_SSL');
  }, 200_000);
});
