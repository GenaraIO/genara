import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { type PluginManifestV2, parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, ep, ev, fn, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { addFunction, buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type App, hasImage, readLog, startApp, stopApp } from './running-app';

type Spec = ReturnType<typeof buildCallsSpec>;
type Pairs = Parameters<typeof buildCallsSpec>[0];

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

/** A stand-in for genara/kafka: which frameworks it has a client for is all that counts here. */
const kafka = (extended: Record<string, string>) => ({
  manifest: load({ manifestVersion: 2, id: 'genara/kafka', version: '0.20.0', displayName: 'Kafka', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', appliesTo: ['event'], contributes: { messaging: { name: 'Kafka' } }, extends: extended }),
  module: { apply: async () => undefined },
});
const KAFKA = kafka({ 'genara/spring-boot': '>=0.14.0 <1.0.0' });

const buildStack = (specData: Spec, more: StackInput['plugins'] = []): StackInput => ({
  plugins: [{ manifest: load(manifestJson), module }, ...more],
  services: Object.keys(specData.services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

const render = async (specData: Spec, more?: StackInput['plugins']) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(specData, more));
  expect(result.errors).toEqual([]);
  // The copy of the model holds the connections, which is what differs.
  const files = Object.fromEntries(store.list().filter((path) => path !== '.genara/spec.json').map((path) => [path, store.read(path)!]));
  return { store, files, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

const SHOP = 'services/shop/src/main/java/app/shop';
const AUDIT = 'services/audit/src/main/java/app/audit';
const CONTROLLER = `${SHOP}/web/ShopController.java`;
const SERVICE = `${SHOP}/service/ShopService.java`;

/** The lines of the body of a method, without what stands around them. */
const readBody = (source: string, method: string): string[] => {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line.startsWith('  public ') && line.includes(` ${method}(`));
  expect(start).toBeGreaterThan(-1);
  return lines.slice(start + 1, lines.indexOf('  }', start)).map((line) => line.trim());
};

describe('the functions of a service', () => {
  it('are methods with their types that return null, in the class named after the service', async () => {
    const { files } = await render(buildCallsSpec([]));
    expect(files[SERVICE]).toBe(`package app.shop.service;

import app.shop.model.*;
import org.springframework.stereotype.Service;

/** The functions of shop. */
@Service
public class ShopService {
  /** update thing. */
  public Order updateThing(UpdateThingInput input) {
    return null;
  }
}
`);
    expect(files[`${SHOP}/model/UpdateThingInput.java`]).toContain('OrderPatch dto');
  });

  it('have a valid name of their own that another function does not change', async () => {
    const add = (count: number) => (spec: Spec): void =>
      [['a', 'notify'], ['b', 'Überprüfe das'], ['c', 'Привет'], ['d', '2 x'], ['e', 'update-thing'], ['f', 'switch']].slice(0, count).forEach(([id, name], index) => addFunction(spec, id!, index + 3, name!, 'shop', id === 'a' ? { inputDataTypeId: 'dt-number' } : {}));
    const { files } = await render(buildCallsSpec([], add(6)));
    expect(files[SERVICE]!.match(/public \S+ \w+\(.*\)/g)).toEqual([
      'public Order updateThing(UpdateThingInput input)', 'public void notify_(BigDecimal input)', 'public void uberprufeDas()', expect.stringMatching(/^public void run\w{6}\(\)$/), 'public void run2X()', 'public void updateThing2()', 'public void switch_()',
    ]);
    const before = (await render(buildCallsSpec([], add(5)))).files[SERVICE]!.split('\n');
    expect(files[SERVICE]!.split('\n').filter((line) => !before.includes(line))).toEqual(['  public void switch_() {']);
  });

  it('change nothing of a project that has none', async () => {
    const { files } = await render(buildCallsSpec([], (spec) => void (spec.functions = {})));
    expect(Object.keys(files).filter((path) => path.includes('/service/'))).toEqual([]);
    expect(files[CONTROLLER]).toContain('public class ShopController {\n  @GetMapping("/orders/{id}")\n  public void getOrder(@PathVariable("id") String id) {\n  }\n');
  });
});

describe('the calls of the connections', () => {
  it('stand in the caller, for endpoints and functions of its own service and of others', async () => {
    const { files } = await render(buildCallsSpec([[ep('patchOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [fn('update'), ep('getOrder')], [fn('record'), ep('writeLog')]]));
    expect(readBody(files[SERVICE]!, 'updateThing')).toEqual(['shopController.getOrder(input.id());', 'return null;']);
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toEqual(['auditClient.writeLog(body);']);
    expect(readBody(files[CONTROLLER]!, 'patchOrder')).toEqual(['shopService.updateThing(new UpdateThingInput(projectId, id, body));']);
    expect(readBody(files[`${AUDIT}/service/AuditService.java`]!, 'record_')).toEqual(['auditController.writeLog(input);']);
    // Each class may need the other: one of the two is looked up at the first call.
    expect(files[SERVICE]).toContain('  private final ShopController shopController;\n\n  ShopService(@Lazy ShopController shopController) {\n    this.shopController = shopController;\n  }\n');
    expect(files[CONTROLLER]).toContain('  ShopController(AuditClient auditClient, ShopService shopService) {');
  });

  it('hand over the input whole when the caller holds one, and leave out what it has no value for', async () => {
    const spec = buildCallsSpec([[ep('writeLog'), fn('record')], [fn('nightly'), fn('update')], [fn('nightly'), ep('getOrder')], [ep('getOrder'), fn('update')]], (model) => addFunction(model, 'nightly', 3, 'nightly', 'shop'));
    const { files } = await render(spec);
    expect(readBody(files[`${AUDIT}/web/AuditController.java`]!, 'writeLog')).toEqual(['auditService.record_(body);']);
    expect(readBody(files[SERVICE]!, 'nightly')).toEqual(['shopController.getOrder();', 'updateThing(new UpdateThingInput());']);
    // The one text it holds is the id by name, and the only text there is for the project.
    expect(readBody(files[CONTROLLER]!, 'getOrder')).toEqual(['shopService.updateThing(new UpdateThingInput(id, id));']);
  });

  it('add one line for a new connection and change no other line of a body', async () => {
    const pairs: Pairs = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')]];
    const before = (await render(buildCallsSpec(pairs))).files[CONTROLLER]!.split('\n');
    const after = (await render(buildCallsSpec([[ep('placeOrder'), ep('getOrder')], ...pairs]))).files[CONTROLLER]!.split('\n');
    expect(after.filter((line) => !before.includes(line))).toEqual(['    getOrder();']);
    expect(before.filter((line) => !after.includes(line))).toEqual([]);
  });

  it('do not move with the order of the connections, and one that leads to itself is none', async () => {
    const pairs: Pairs = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [ep('placeOrder'), ep('getOrder')], [ep('placeOrder'), ep('placeOrder')]];
    const { files } = await render(buildCallsSpec(pairs));
    expect((await render(buildCallsSpec([...pairs].reverse()))).files).toEqual(files);
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toHaveLength(3);
    await assertDeterministic(buildStack(buildCallsSpec(pairs)));
  });

  it('leave out the one that closes a circle, the newest, and name it', async () => {
    const age = (days: number[]) => (spec: Spec): void => Object.values(spec.connections).forEach((entry, index) => void (entry.createdAt = new Date(Date.UTC(2026, 0, days[index]!))));
    const circle: Pairs = [[ep('placeOrder'), fn('update')], [fn('update'), ep('getOrder')], [ep('getOrder'), ep('placeOrder')]];
    const { files, log } = await render(buildCallsSpec(circle, age([1, 2, 3])));
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toHaveLength(1);
    expect(readBody(files[CONTROLLER]!, 'getOrder')).toEqual([]);
    expect(log).toContain('warn: shop: no line stands for "getOrder" of shop -> "placeOrder" of shop: the call closes a circle');

    const other = await render(buildCallsSpec(circle, age([3, 1, 2])));
    expect(readBody(other.files[CONTROLLER]!, 'placeOrder')).toEqual([]);
    expect(readBody(other.files[CONTROLLER]!, 'getOrder')).toHaveLength(1);
  });

  it('name a function of another app, which nothing can carry a call to', async () => {
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), fn('record')]]));
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toEqual([]);
    expect(log).toContain('warn: shop: calls "record" of audit, which runs in another app: a function has no route');
  });

  it('name what has no line in a service of a workload: calls to its neighbours, and events', async () => {
    const pairs: Pairs = [[ep('placeOrder'), ep('writeLog')], [ep('placeOrder'), fn('record')], [ep('placeOrder'), ev('placed')], [ev('placed'), fn('record')], [ep('patchOrder'), fn('update')]];
    const group = (...serviceIds: string[]) => buildCallsSpec(pairs, (spec) => void (spec.workloads = workloadsOf([{ name: 'core', serviceIds }]) as Spec['workloads']));
    const reason = 'the workload core runs its services in one app, and genara/spring-boot writes one app per service';
    const { files, log } = await render(group('shop', 'audit'), [KAFKA]);
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toEqual([]);
    expect(readBody(files[CONTROLLER]!, 'patchOrder')).toHaveLength(1);
    expect(log).toContain(`warn: shop: no line stands for "record" of audit, "writeLog" of audit, event "order.placed": ${reason}; take shop out of the workload to get them`);
    expect(log).toContain(`warn: audit: no line stands for event "order.placed": ${reason}`);
    expect(log).not.toContain('runs in another app');

    // Without genara/kafka no event has a line anywhere, and one alone in its workload has no neighbours.
    expect((await render(group('shop', 'audit'))).log).toContain(`warn: shop: no line stands for "record" of audit, "writeLog" of audit: ${reason}`);
    const alone = await render(group('shop'));
    expect(readBody(alone.files[CONTROLLER]!, 'placeOrder')).toEqual(['auditClient.writeLog(body);']);
    expect(alone.log).not.toContain('the workload core');
  });

  it('send and receive events only where genara/kafka has a client for Spring Boot', async () => {
    const pairs: Pairs = [[ep('placeOrder'), ev('placed')], [ev('placed'), fn('record')], [fn('record'), ev('placed')]];
    const plain = await render(buildCallsSpec([]));
    expect((await render(buildCallsSpec(pairs))).files).toEqual(plain.files);
    expect((await render(buildCallsSpec(pairs), [kafka({})])).files).toEqual(plain.files);

    const { files, log } = await render(buildCallsSpec(pairs), [KAFKA]);
    expect(readBody(files[CONTROLLER]!, 'placeOrder')).toEqual(['kafkaPublisher.sendOrderPlaced(body);']);
    expect(files[`${AUDIT}/kafka/KafkaHandlers.java`]).toContain('  void onOrderPlaced(@Payload @Valid Order payload) {\n    auditService.record_(payload);\n  }\n');
    expect(files[`${AUDIT}/model/Order.java`]).toBeDefined();
    expect(log).toContain('warn: audit: no line stands for "record" of audit -> event "order.placed": the call closes a circle');
  });
});

/** Names and types that are easy to get wrong: records called like classes of the code, an id in two types, headers, a parameter called like a field. */
const HARD = buildCallsSpec([[ep('trace'), fn('update')], [ep('trace'), fn('start')], [ep('trace'), ep('writeLog')], [fn('start'), ep('trace')], [fn('start'), ep('read')], [fn('start'), ep('find')]], (spec) => {
  const at = { createdAt: new Date(0), updatedAt: new Date(0) };
  const field = (parentDataTypeId: string, name: string, extra: object = {}): void =>
    void (spec.fields[`${parentDataTypeId}-${name}`] = { ...at, id: `${parentDataTypeId}-${name}`, name, parentDataTypeId, dataTypeId: 'dt-string', isRequired: true, ...extra } as Spec['fields'][string]);
  for (const [id, name] of [['service', 'Service'], ['lazy', 'Lazy'], ['client', 'AuditClient'], ['start', 'StartInput'], ['trace', 'TraceHeaders']] as const) spec.dataTypes[id] = { ...at, id, name, isPredefined: false } as Spec['dataTypes'][string];
  for (const id of ['service', 'lazy', 'client']) field(id, 'name');
  field('trace', 'x-trace');
  field('trace', 'x-part', { isRequired: false });
  field('start', 'id', { constraints: { format: 'uuid' } });
  field('start', 'note', { isRequired: false });
  field('start', 'headers', { dataTypeId: 'trace' });
  field('start', 'service', { dataTypeId: 'service' });
  Object.assign(spec.functions['update']!, { inputDataTypeId: 'lazy', outputDataTypeId: undefined });
  addFunction(spec, 'start', 3, 'start', 'shop', { inputDataTypeId: 'start' });
  const endpoint = (id: string, path: string, serviceId: string, extra: object = {}): void => void (spec.endpoints[id] = { ...at, id, name: id, method: 'PUT', path, serviceId, ...extra } as Spec['endpoints'][string]);
  endpoint('trace', '/traces/:shopService', 'shop', { headerDatatypeId: 'trace', bodyDatatypeId: 'service' });
  endpoint('read', '/reads/:id', 'shop', { headerDatatypeId: 'trace' });
  endpoint('find', '/finds/:id', 'audit', { headerDatatypeId: 'trace', bodyDatatypeId: 'client' });
  Object.values(spec.connections).forEach((entry, index) => void (entry.createdAt = new Date(Date.UTC(2026, 0, index + 1))));
});

describe('the calls with names and types that are easy to get wrong', () => {
  it('read a field past a parameter of its name, change an id into the type asked for, and pass headers on', async () => {
    const { files, log } = await render(HARD);
    expect(readBody(files[CONTROLLER]!, 'trace')).toEqual([
      'auditClient.writeLog();',
      'this.shopService.start(new StartInput(new SimpleTypeConverter().convertIfNecessary(shopService, UUID.class), null, new TraceHeaders(xTrace, xPart), body));',
      'this.shopService.updateThing(new Lazy(shopService));',
    ]);
    expect(readBody(files[SERVICE]!, 'start')).toEqual(['auditClient.find(input.id().toString(), input.headers());', 'shopController.read(input.id().toString(), input.headers().xTrace(), input.headers().xPart());']);
    expect(files[SERVICE]).toContain('ShopService(app.shop.clients.AuditClient auditClient, @org.springframework.context.annotation.Lazy ShopController shopController) {');
    expect(log).toContain('"start" of shop -> "trace" of shop');
  });
});

describe.skipIf(!hasImage)('the calls in a running app', () => {
  let app: App;

  beforeAll(async () => {
    const { store } = await render(HARD);
    // The two bodies the model holds no value for, and a trace of each call.
    const fill = (_path: string, source: string): string =>
      source
        .replace('auditClient.writeLog();\n    ', '')
        .replace('auditClient.find(input.id().toString(), input.headers());', 'System.out.println("GOT start " + input);')
        .replace('updateThing(Lazy input) {\n', 'updateThing(Lazy input) {\n    System.out.println("GOT update " + input);\n')
        .replace(/( read\(.*\) \{\n)/, '$1    System.out.println("GOT read " + id + " " + xTrace + " " + xPart);\n'); // the head of the handler `read`
    app = await startApp(store, 'services/shop', { AUDIT_URL: 'http://localhost:9' }, fill);
  }, 600_000);

  afterAll(() => stopApp(app));

  it('go from the controller to the class of the functions and back', async () => {
    const id = '0b0e8d1c-6f0a-4c5e-9f57-3f5f3c1f5a11';
    const response = await fetch(`${app.base}/traces/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-trace': 't1' }, body: '{"name":"s"}' });
    expect(response.status).toBe(200);
    expect(readLog(app).split('\n').filter((line) => line.startsWith('GOT '))).toEqual([
      `GOT start StartInput[id=${id}, note=null, headers=TraceHeaders[xTrace=t1, xPart=null], service=Service[name=s]]`,
      `GOT read ${id} t1 null`,
      `GOT update Lazy[name=${id}]`,
    ]);
  });

  it('answer 400 to an id that is none, as Spring does for any other value it cannot read', async () => {
    const response = await fetch(`${app.base}/traces/nope`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-trace': 't1' }, body: '{"name":"s"}' });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: expect.objectContaining({ title: 'Bad Request' }) });
  });
});
