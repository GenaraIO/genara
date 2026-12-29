import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { buildSpec, buildStack, load, type Spec } from './events-spec';
import { startProcess, testRunningApps } from './running-apps';

const NEST = [{ manifest: load(nestManifestJson), module: nestModule }];

const render = async (specData?: Spec) => {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(NEST, specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log).join('\n') };
};

describe('genara/nats for NestJS', () => {
  it('writes a typed method per event an app sends, and what it reads by event', async () => {
    const { store, log } = await render();
    const shop = store.read('services/shop/src/nats.service.ts')!;
    expect(shop).toContain("  async sendOrderPlaced(payload: Order): Promise<void> {\n    await this.publish('order.placed', payload);\n");
    expect(shop).toContain('  async sendOrderNoted(payload: string): Promise<void> {\n');
    expect(shop).toContain('  async sendShopClosed(payload: string): Promise<void> {\n');
    expect(shop).toContain('export const CONSUMED = {} as const satisfies Record<string, Place>;');
    // Both events of the stream, whichever app creates it.
    expect(shop).toContain("  ORDER: { subjects: ['order.noted', 'order.placed'], retention: RetentionPolicy.Limits },\n  SHOP_CLOSED: ");
    const audit = store.read('services/audit/src/nats.service.ts')!;
    expect(audit).toContain("  'order.noted': { stream: 'ORDER', subject: 'order.noted' },\n");
    expect(audit).toContain("export type EventPayloads = {\n  ShopClosed: string;\n  'order.noted': string;\n  'order.placed': Order;\n};");
    for (const service of ['shop', 'audit']) {
      expect(store.read(`services/${service}/src/app.module.ts`)).toContain('NatsService');
      expect(JSON.parse(store.read(`services/${service}/package.json`)!).dependencies).toMatchObject({ '@nats-io/jetstream': '^3.5.0', '@nats-io/transport-node': '^3.5.0' });
      expect(store.read(`services/${service}/.env-example`)).toContain(`NATS_URL=nats://localhost:4222\n# With the accounts of nats-accounts.yaml:\n# NATS_JS_API_PREFIX=JS.S.API\n# NATS_INBOX_PREFIX=_INBOX_${service}\n`);
    }
    expect(log).not.toContain('no code sends or receives');
    expect(log).not.toContain('not an app of a framework');
  });

  it('sends and reads the names of the model where the code has its own', async () => {
    const spec = buildSpec();
    spec.fields['order-id'] = { ...spec.fields['order-id']!, name: 'constructor' };
    const { store } = await render(spec);
    const audit = store.read('services/audit/src/nats.service.ts')!;
    for (const text of ["import { toCode, toModel } from './utils/field-names';", "JSON.parse(text || 'null', toCode)", 'JSON.stringify(payload ?? null, toModel)']) expect(audit).toContain(text);
  });

  it('is called by the methods of the model, and hands each event to them', async () => {
    const { store } = await render();
    expect(store.read('services/shop/src/orders/orders.service.ts')).toContain('await this.nats.sendOrderPlaced(body);');
    const handlers = store.read('services/audit/src/nats/nats-handlers.ts')!;
    expect(handlers).toContain("    this.nats.on('order.placed', async (payload) => {\n");
    expect(handlers).toContain("    this.nats.on('ShopClosed', async () => {\n");
  });

  it('writes nothing for an app without events', async () => {
    const { store } = await render(buildSpec([]));
    expect(store.list().filter((path) => path.includes('nats'))).toEqual([]);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(buildStack(NEST));
  });
});

// What stands in the methods of `audit`: the calls the events make, one that fails twice and one that takes its time.
const FILL: Record<string, string> = {
  record: `console.log('GOT record ' + id); if (id === 'flaky' && ++tries < 3) throw new TypeError('not yet'); if (id === 'slow') { await new Promise((resolve) => setTimeout(resolve, 2000)); console.log('GOT slow end'); }`,
  recordAgain: `console.log('GOT again ' + id);`,
  readNote: `console.log('GOT note ' + input); await this.nats.sendShopClosed(input);`,
  close: `console.log('GOT close');`,
};

testRunningApps('NestJS', true, {
  // Below the plugin, so the apps find the packages of the workspace.
  parent: join(import.meta.dir, '..'),
  render: async (specData) => (await render(specData)).store,
  fill(path, source) {
    // What the model has no value for.
    if (path.endsWith('orders.service.ts')) return source.replace(/sendOrderNoted\([^)]*\)/, 'sendOrderNoted(body.id)');
    if (!path.endsWith('audit/src/audit/audit.service.ts')) return source;
    let filled = source.replace(/^@Injectable/m, 'let tries = 0;\n@Injectable');
    // The body of a method up to its own closing brace.
    for (const [method, body] of Object.entries(FILL)) filled = filled.replace(new RegExp(`(async ${method}\\([^)]*\\): Promise<void> \\{)[^}]*\\}`), (_all, open: string) => `${open} ${body} }`);
    return filled;
  },
  start: (folder, env) => startProcess([process.execPath, 'src/main.ts'], folder, env),
});
