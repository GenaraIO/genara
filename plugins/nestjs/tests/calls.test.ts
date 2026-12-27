import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, connectionsOf, ep, ev, fn, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { addFunction, buildCallsSpec } from './calls-fixture';

type Spec = ReturnType<typeof buildCallsSpec>;

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const buildStack = (spec: Spec, groups: Parameters<typeof workloadsOf>[0] = []): StackInput => ({
  plugins: [{ manifest: load(manifestJson), module }],
  services: [],
  spec: stubSpec(),
  specData: { ...spec, workloads: workloadsOf(groups), plugins: [{ id: 'genara/nestjs', version: '0.21.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }] } as never,
});

const render = async (spec: Spec, groups: Parameters<typeof workloadsOf>[0] = []) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(spec, groups));
  expect(result.errors).toEqual([]);
  // The copy of the model holds the connections, which is what differs.
  const files = Object.fromEntries(store.list().filter((path) => path !== '.genara/spec.json').map((path) => [path, store.read(path)!]));
  return { files, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

const APP = [{ name: 'app', serviceIds: ['shop', 'audit'] }];
const SHOP = 'services/shop/src/shop/shop.service.ts';
const ORDERS = 'services/shop/src/orders/orders.service.ts';

/** The lines of the body of a method, without what stands around them. */
const readBody = (source: string, method: string): string[] => {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`  async ${method}(`));
  expect(start).toBeGreaterThan(-1);
  const head = lines.findIndex((line, index) => index >= start && (line.endsWith('{') || line.endsWith('{}')) && line.includes('Promise<'));
  return lines[head]!.endsWith('{}') ? [] : lines.slice(head + 1, lines.indexOf('  }', head)).map((line) => line.trim());
};

describe('the functions of a service', () => {
  it('are methods with their types and an empty body, in the class named after the service', async () => {
    const { files } = await render(buildCallsSpec([]));
    expect(files[SHOP]).toContain("import type { Order } from '../dto/order.dto';");
    expect(files[SHOP]).toContain('async updateThing({ projectId, id, dto }: UpdateThingInput): Promise<Order> {}');
    expect(files['services/audit/src/audit/audit.service.ts']).toContain('async record({ id, total }: Order): Promise<void> {}');
    expect(files['services/shop/src/dto/update-thing-input.dto.ts']).toContain('class UpdateThingInput');
    expect(files['services/shop/src/app.module.ts']).toContain('ShopService');
    expect(files['services/shop/src/shop/shop.controller.ts']).toBeUndefined();
    expect(files['services/shop/README.md']).toContain('- function "update thing": `updateThing({ projectId, id, dto }: UpdateThingInput)` returns `Order`. update thing.');
  });

  it('take a scalar and a type without fields as one parameter, and nothing without an input', async () => {
    const { files } = await render(
      buildCallsSpec([], (spec) => {
        addFunction(spec, 'scalar', 3, 'by name', 'shop', { inputDataTypeId: 'dt-string', outputDataTypeId: 'dt-number' });
        addFunction(spec, 'bare', 4, 'bare', 'shop', { inputDataTypeId: 'empty' });
        addFunction(spec, 'none', 5, 'none', 'shop');
      }),
    );
    expect(files[SHOP]).toContain('async byName(input: string): Promise<number> {}');
    expect(files[SHOP]).toContain('async bare(input: Empty): Promise<void> {}');
    expect(files[SHOP]).toContain('async none(): Promise<void> {}');
  });

  it('give a field that cannot be a variable another name', async () => {
    const { files } = await render(buildCallsSpec([], (spec) => addFunction(spec, 'odd', 3, 'odd', 'shop', { inputDataTypeId: 'odd' })));
    const text = files[SHOP]!.replace(/\s+/g, ' '); // any run of spaces and line breaks is one space
    expect(text).toContain("'x-id': xId");
    expect(text).toMatch(/class: \w+/); // the field `class`, bound to some other word
    expect(text).toMatch(/await: \w+/); // the field `await`, bound to some other word
    expect(text).not.toMatch(/class: class\b|await: await\b/); // either of them bound to itself
    expect(() => new Bun.Transpiler({ loader: 'ts' }).transformSync(files[SHOP]!)).not.toThrow();
  });

  it('have a valid name of their own that another function does not change', async () => {
    const names = (spec: Spec): void => {
      addFunction(spec, 'umlaut', 3, 'authdb Passwort prüfen', 'shop');
      addFunction(spec, 'twin', 4, 'getOrder', 'shop');
      addFunction(spec, 'cyrillic', 5, 'проверить', 'shop');
      addFunction(spec, 'digit', 6, '2fa', 'shop');
    };
    const before = (await render(buildCallsSpec([], names))).files[SHOP]!;
    expect(before).toContain('async authdbPasswortPrufen(): Promise<void> {}');
    expect(before).toContain('async getOrder2(): Promise<void> {}');
    expect(before).toMatch(/async run[0-9A-Za-z]{6}\(\): Promise<void> \{\}/); // run and six characters of the hash

    const after = (await render(buildCallsSpec([], (spec) => (names(spec), addFunction(spec, 'a-late', 9, 'getOrder', 'shop'))))).files[SHOP]!;
    expect(after.split('\n').filter((line) => !before.split('\n').includes(line))).toEqual(['  async getOrder3(): Promise<void> {}']);
  });

  it('change nothing of a project that has none', async () => {
    const { files } = await render(buildCallsSpec([], (spec) => void (spec.functions = {})));
    expect(files[SHOP]).toBeUndefined();
    expect(files['services/shop/README.md']).not.toContain('starts with a line per call');
  });
});

describe('the calls of the connections', () => {
  it('stand in the caller, for endpoints and functions of its own service and of others', async () => {
    const { files } = await render(buildCallsSpec([[ep('patchOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [fn('update'), ep('getOrder')], [fn('record'), ep('writeLog')]]));
    expect(readBody(files[SHOP]!, 'updateThing')).toEqual(['await this.orders.getOrder(id);']);
    expect(readBody(files[ORDERS]!, 'placeOrder')).toEqual(['await this.auditClient.writeLog(body);']);
    expect(readBody(files['services/shop/src/projects/projects.service.ts']!, 'patchOrder')).toEqual(['await this.shop.updateThing({ projectId, id, dto: body });']);
    expect(files['services/shop/README.md']).toContain('starts with a line per call');
  });

  it('hand over the input whole when the caller holds one, and leave out what it has no value for', async () => {
    const spec = buildCallsSpec([[ep('writeLog'), fn('record')], [fn('nightly'), fn('update')], [fn('nightly'), ep('getOrder')], [ep('getOrder'), fn('update')]], (model) => addFunction(model, 'nightly', 3, 'nightly', 'shop'));
    const { files } = await render(spec);
    expect(readBody(files['services/audit/src/log/log.service.ts']!, 'writeLog')).toEqual(['await this.audit.record(body);']);
    expect(readBody(files[SHOP]!, 'nightly')).toEqual(['await this.orders.getOrder();', 'await this.updateThing({});']);
    // The one text it holds is the id by name, and the only text there is for the project.
    expect(readBody(files[ORDERS]!, 'getOrder')).toEqual(['await this.shop.updateThing({ projectId: id, id });']);
  });

  it('add one line for a new connection and change no other line of a body', async () => {
    const pairs: Parameters<typeof buildCallsSpec>[0] = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')]];
    const before = (await render(buildCallsSpec(pairs))).files[ORDERS]!;
    const after = (await render(buildCallsSpec([[ep('placeOrder'), ep('getOrder')], ...pairs]))).files[ORDERS]!;
    const added = after.split('\n').filter((line) => !before.split('\n').includes(line));
    expect(added).toEqual(['    await this.getOrder();']);
    expect(before.split('\n').filter((line) => !after.split('\n').includes(line))).toEqual([]);
  });

  it('do not move with the order of the connections, and one that leads to itself is none', async () => {
    const pairs: Parameters<typeof buildCallsSpec>[0] = [[ep('placeOrder'), fn('update')], [ep('placeOrder'), ep('writeLog')], [ep('placeOrder'), ep('getOrder')], [ep('placeOrder'), ep('placeOrder')]];
    const { files } = await render(buildCallsSpec(pairs));
    expect((await render(buildCallsSpec([...pairs].reverse()))).files).toEqual(files);
    expect(readBody(files[ORDERS]!, 'placeOrder')).toHaveLength(3);
    await assertDeterministic(buildStack(buildCallsSpec(pairs)));
  });

  it('take a class that leads back with forwardRef', async () => {
    const { files } = await render(buildCallsSpec([[ep('placeOrder'), fn('update')], [fn('update'), ep('getOrder')]]));
    expect(files[SHOP]).toContain('@Inject(forwardRef(() => OrdersService)) private readonly orders: Relation<OrdersService>');
    expect(files[ORDERS]).toContain('@Inject(forwardRef(() => ShopService)) private readonly shop: Relation<ShopService>');
  });

  it('leave out the one that closes a circle, the newest, and name it', async () => {
    const age = (days: number[]) => (spec: Spec): void => Object.values(spec.connections).forEach((entry, index) => void (entry.createdAt = new Date(Date.UTC(2026, 0, days[index]!))));
    const circle: Parameters<typeof buildCallsSpec>[0] = [[ep('placeOrder'), fn('update')], [fn('update'), ep('getOrder')], [ep('getOrder'), ep('placeOrder')]];
    const { files, log } = await render(buildCallsSpec(circle, age([1, 2, 3])));
    expect(readBody(files[ORDERS]!, 'placeOrder')).toHaveLength(1);
    expect(readBody(files[SHOP]!, 'updateThing')).toEqual(['await this.orders.getOrder(id);']);
    expect(readBody(files[ORDERS]!, 'getOrder')).toEqual([]);
    expect(log).toContain('warn: shop: no line stands for "getOrder" of shop -> "placeOrder" of shop: the call closes a circle');

    const other = await render(buildCallsSpec(circle, age([3, 1, 2])));
    expect(readBody(other.files[ORDERS]!, 'placeOrder')).toEqual([]);
    expect(readBody(other.files[ORDERS]!, 'getOrder')).toHaveLength(1);
    // The class stays at hand for a call written by hand.
    expect(other.files[ORDERS]).toContain('private readonly shop: Relation<ShopService>');
  });

  it('count a circle through an event only where something carries it', async () => {
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), ev('placed')], [ev('placed'), fn('update')], [fn('update'), ep('placeOrder')]]));
    expect(readBody(files[SHOP]!, 'updateThing')).toHaveLength(1);
    expect(log).not.toContain('closes a circle');
  });

  it('go to a class of the same app in a workload, also to a function of another service', async () => {
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), fn('record')], [fn('update'), ep('writeLog')]]), APP);
    const orders = files['services/app/src/shop/orders/orders.service.ts']!;
    expect(orders).toContain("import { AuditService } from '../../audit/audit/audit.service';");
    expect(readBody(orders, 'placeOrder')).toEqual(['await this.audit.record(body);']);
    expect(readBody(files['services/app/src/shop/shop/shop.service.ts']!, 'updateThing')).toEqual(['await this.log.writeLog();']);
    expect(log).not.toContain('a function has no route');
  });

  it('name a function of another app, which nothing can carry a call to', async () => {
    const { files, log } = await render(buildCallsSpec([[ep('placeOrder'), fn('record')]]));
    expect(readBody(files[ORDERS]!, 'placeOrder')).toEqual([]);
    expect(log).toContain('warn: shop: calls "record" of audit, which runs in another app: a function has no route');
  });

  it('say nothing about events without a plugin that carries them', async () => {
    const plain = await render(buildCallsSpec([]));
    const { files } = await render(buildCallsSpec([[ep('placeOrder'), ev('placed')], [ev('placed'), fn('record')]]));
    expect(files).toEqual(plain.files);
  });

  it('say nothing about what a cron job starts', async () => {
    const plain = await render(buildCallsSpec([]));
    const spec = buildCallsSpec([], (model) => {
      model.cronJobs = { nightly: { id: 'nightly', name: 'nightly', schedule: '0 3 * * *', serviceId: 'shop' } } as never;
      model.connections = Object.fromEntries(Object.values(connectionsOf([{ type: 'cronJob', id: 'nightly' } as never, fn('update')])).map((entry) => [entry.id, entry]));
    });
    expect((await render(spec)).files[SHOP]).toBe(plain.files[SHOP]!);
  });
});
