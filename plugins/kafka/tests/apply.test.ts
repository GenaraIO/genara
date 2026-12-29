import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { withEvents } from './flows.test';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// The services the framework plugin renders in this test: its own scope in the spec.
const scoped = (spec: unknown, serviceIds: string[]): never =>
  ({ ...(spec as object), plugins: [{ id: 'genara/nestjs', version: '0.2.0', configuration: { options: {}, rules: {} }, ...(serviceIds.length > 0 ? { appliesTo: serviceIds.map((id) => ({ type: 'service', id })) } : {}) }] }) as never;

const stack = (): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module },
  ],
  services: [],
  spec: stubSpec(),
  specData: scoped(withEvents(), ['svc-audit']),
});

const SERVICE = 'services/audit-api';

describe('genara/kafka', () => {
  it('writes the service with the topics of its connections, registers it, adds the client and documents the env', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const service = store.read(`${SERVICE}/src/kafka.service.ts`)!;
    expect(service).toContain('export const PUBLISHED_TOPICS = ["audit.logged"] as const;');
    expect(service).toContain('export const CONSUMED_TOPICS = ["invoice.created"] as const;');
    expect(service).toContain("import { KafkaJS } from '@confluentinc/kafka-javascript';");
    expect(service).toContain('await this.consumer.subscribe({ topics: [...CONSUMED_TOPICS] });');
    expect(() => new Bun.Transpiler({ loader: 'ts' }).transformSync(service)).not.toThrow();

    const appModule = store.read(`${SERVICE}/src/app.module.ts`)!;
    expect(appModule).toContain("import { KafkaService } from './kafka.service';");
    expect(appModule).toMatch(/providers: \[[^\]]*KafkaService/);

    const pkg = JSON.parse(store.read(`${SERVICE}/package.json`)!) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['@confluentinc/kafka-javascript']).toMatch(/^\^1\./);

    const env = store.read(`${SERVICE}/.env-example`)!;
    expect(env).toContain('KAFKA_BROKERS=localhost:9092');
    expect(env).toContain('KAFKA_GROUP_ID=audit-api');
  });

  it('sends and reads the names of the model where the code has its own', async () => {
    const store = new MemoryStore();
    const base = stack();
    const spec = structuredClone(base.specData) as unknown as { fields: Record<string, { name: string }> };
    for (const field of Object.values(spec.fields)) if (field.name === 'invoiceNumber') field.name = 'constructor';
    expect((await runStack(store, { ...base, specData: spec as never })).errors).toEqual([]);
    const service = store.read(`${SERVICE}/src/kafka.service.ts`)!;
    for (const text of ["import { toCode, toModel } from './utils/field-names';", 'JSON.parse(raw, toCode)', 'JSON.stringify(payload, toModel)']) expect(service).toContain(text);
  });

  it('has a typed method per event it sends and types what it reads', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const service = store.read(`${SERVICE}/src/kafka.service.ts`)!;
    expect(service).toContain("import type { Invoice } from './dto/invoice.dto';");
    expect(service).toContain("export type EventPayloads = {\n  'invoice.created': Invoice;\n};");
    expect(service).toContain("async sendAuditLogged(payload: string, key?: string): Promise<void> {\n    await this.publish('audit.logged', payload, key);");
    expect(service).toContain('on<Topic extends (typeof CONSUMED_TOPICS)[number]>(topic: Topic, handler: KafkaHandler<EventPayloads[Topic]>): void {');
  });

  it('is called by the methods the model connects, and hands what it reads to theirs', async () => {
    const input = stack();
    const spec = withEvents();
    spec.functions['p-audit'] = { ...spec.functions['p-audit']!, inputDataTypeId: 'dt-invoice' };
    input.specData = scoped(spec, []);
    const store = new MemoryStore();
    expect((await runStack(store, input)).errors).toEqual([]);

    expect(store.read('services/billing-api/src/invoices/invoices.service.ts')).toContain('    await this.kafka.sendInvoiceCreated(body);\n');
    // The payload is a text, and the function holds one text only.
    expect(store.read(`${SERVICE}/src/audit-api/audit-api.service.ts`)).toContain('await this.kafka.sendAuditLogged(invoiceNumber);');
    const handlers = store.read(`${SERVICE}/src/kafka/kafka-handlers.ts`)!;
    expect(handlers).toContain("this.kafka.on('invoice.created', async (payload) => {\n      await this.auditApi.record(await readClass(Invoice, payload));\n    });");
    expect(store.read(`${SERVICE}/src/app.module.ts`)).toMatch(/providers: \[[^\]]*KafkaHandlers[^\]]*KafkaService/); // both, in this order, within the brackets
    // It only sends: the type of the payload is imported for that alone.
    const sender = store.read('services/billing-api/src/kafka.service.ts')!;
    expect(sender).toContain("import type { Invoice } from './dto/invoice.dto';");
    expect(sender).toContain('async sendInvoiceCreated(payload: Invoice, key?: string): Promise<void> {');
    expect(sender).toContain('export type EventPayloads = {};');
    expect(store.read('services/billing-api/src/kafka/kafka-handlers.ts')).toBeNull();
  });

  it('does not send an event from the method that event starts, whose circle would never end', async () => {
    const input = stack();
    const spec = withEvents();
    const newest = { id: 'back', createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z', from: { type: 'function', id: 'p-audit' }, to: { type: 'event', id: 'ev-created' } };
    input.specData = scoped({ ...spec, connections: { ...spec.connections, back: newest } }, []);
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);

    const audit = store.read(`${SERVICE}/src/audit-api/audit-api.service.ts`)!;
    expect(audit).toContain('sendAuditLogged');
    expect(audit).not.toContain('sendInvoiceCreated');
    expect(store.read(`${SERVICE}/src/kafka/kafka-handlers.ts`)).toContain("this.kafka.on('invoice.created'");
    // The method to send it is there for a call written by hand.
    expect(store.read(`${SERVICE}/src/kafka.service.ts`)).toContain('async sendInvoiceCreated(');
    expect(Object.values(result.reports).flatMap((report) => report.log).join('\n')).toContain('warn: audit-api: no line stands for "record" of audit-api -> event "invoice.created"');
  });

  it('imports nothing a handler does not use', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const handlers = store.read(`${SERVICE}/src/kafka/kafka-handlers.ts`)!;
    expect(handlers).toContain("this.kafka.on('invoice.created', async () => {\n      await this.auditApi.record();\n    });");
    expect(handlers).not.toContain('plainToInstance');
    expect(handlers).not.toContain('Invoice }');
  });

  it('leaves an event it does not apply to without a client and a call, and the render names the event', async () => {
    const input = stack();
    const spec = scoped(withEvents(), []) as { plugins: object[] };
    spec.plugins.push({ id: 'genara/kafka', version: manifest.version, configuration: { options: {}, rules: {} }, appliesTo: [{ type: 'event', id: 'ev-logged' }] });
    input.specData = spec as never;
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);
    expect(Object.values(result.reports).flatMap(({ log }) => log).join('\n')).toContain('billing-api: no code sends or receives the event "invoice.created"');
    expect(store.read('services/billing-api/src/invoices/invoices.service.ts')).not.toContain('kafka');
    expect(store.read(`${SERVICE}/src/audit-api/audit-api.service.ts`)).toContain('sendAuditLogged');
  });

  it('writes nothing for a service no event arrow touches', async () => {
    const store = new MemoryStore();
    const input = stack();
    input.services = [{ id: 'svc-api' }];
    input.specData = { ...withEvents(), events: {}, connections: {} } as never;
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);

    expect(store.list().some((path) => path.includes('kafka'))).toBe(false);
    expect(store.read('services/billing-api/.env-example')).not.toContain('KAFKA');
    expect(store.read('services/billing-api/src/app.module.ts')).not.toContain('Kafka');
  });

  it('does not duplicate the env block or the registration on a second run', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());

    expect(store.read(`${SERVICE}/.env-example`)!.split('# Kafka (genara/kafka)').length).toBe(2);
    expect(store.read(`${SERVICE}/src/app.module.ts`)!.split('KafkaService').length - 1).toBeLessThanOrEqual(3);
  });

  it('is reproducible', async () => {
    await assertDeterministic(stack());
  });
});
