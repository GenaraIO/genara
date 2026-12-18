import { describe, expect, test } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import { SPEC, stack } from './fixture';

const render = async (specData = SPEC) => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return store;
};

describe('a command line service', () => {
  test('writes the app with a command and a handler per endpoint', async () => {
    const store = await render();
    const pkg = JSON.parse(store.read('services/tool-cli/package.json')!);
    expect(pkg.bin).toEqual({ 'tool-cli': 'dist/main.js' });
    expect(pkg.dependencies.commander).toBeDefined();
    const pack = store.read('services/tool-cli/src/commands/plugin-pack.ts')!;
    expect(pack).toContain('commandFor(program, ["plugin","pack"])');
    expect(pack).toContain('.argument("[dir]", "Plugin directory, default .")');
    expect(pack).toContain('.option("--out <value>", "archive file")');
    expect(pack).toContain('.option("--level <number>", "compression level", parseNumber)');
    expect(pack).toContain('.option("--dry-run", "write nothing")');
    expect(pack).toContain('"dryRun": options["dryRun"]');
    expect(store.read('services/tool-cli/src/handlers/plugin-pack.ts')).toContain('export async function pluginPack(args: PluginPackArgs)');
    expect(store.read('services/tool-cli/src/types.ts')).toContain('level?: number;');
    expect(store.read('services/tool-cli/src/commands/run.ts')).toContain('["run"]');
    expect(store.read('services/tool-cli/src/transport.ts')).toBeNull();
  });

  test('an empty scope writes no command line service', async () => {
    const store = await render({ ...SPEC, plugins: [{ ...(SPEC.plugins as unknown as object[])[0]!, serviceIds: [] }] as never });
    expect(store.read('services/tool-cli/package.json')).toBeNull();
    expect(store.read('services/shop-cli/package.json')).not.toBeNull();
  });
});

describe('a REST client group', () => {
  test('maps collection, item and action routes to nouns and verbs', async () => {
    const store = await render();
    const files = store.list().filter((path) => path.startsWith('services/shop-cli/src/commands/')).sort();
    expect(files).toEqual(['orders-cancel.ts', 'orders-create.ts', 'orders-get.ts', 'orders-list.ts', 'shops-list.ts'].map((file) => `services/shop-cli/src/commands/${file}`));
    const create = store.read('services/shop-cli/src/commands/orders-create.ts')!;
    expect(create).toContain('.requiredOption("--shop <value>", "shopId in the path")');
    expect(create).toContain('.requiredOption("--total <number>", "Total amount", parseNumber)');
    expect(create).toContain('path: `/shop-service/${encodeURIComponent(String(args["shop"]))}/orders`');
    expect(create).toContain('body: { "total": args["total"], "items": args["items"] }');
    const cancel = store.read('services/shop-cli/src/commands/orders-cancel.ts')!;
    expect(cancel).toContain('.argument("<id>", "id in the path")');
    expect(cancel).toContain('body: args["data"]');
    expect(store.read('services/shop-cli/src/handlers/orders-get.ts')).toBeNull();
    expect(store.read('services/shop-cli/src/transport.ts')).toContain('SHOP_CLI_API_URL');
    expect(store.read('services/shop-cli/tests/commands.test.ts')).toContain('"path":"/shop-service/x/orders/x/cancel"');
  });

  test('a prefix gives one executable per first word', async () => {
    const plugins = [{ ...(SPEC.plugins as unknown as object[])[0]!, configuration: { rules: {}, options: { clients: [{ name: 'shop-cli', serviceIds: ['api'] }], binPrefix: 'shop' } } }];
    const store = await render({ ...SPEC, plugins } as never);
    expect(JSON.parse(store.read('services/shop-cli/package.json')!).bin).toEqual({ 'shop-orders': 'dist/bin/orders.js', 'shop-shops': 'dist/bin/shops.js' });
    expect(store.read('services/shop-cli/src/bin/orders.ts')).toContain('await run(["orders", ...process.argv.slice(2)]);');
  });
});

test('re-render changes nothing', async () => {
  const store = new MemoryStore();
  await runStack(store, stack());
  const first = store.read('services/tool-cli/package.json');
  await runStack(store, stack());
  expect(store.read('services/tool-cli/package.json')).toBe(first);
});

test('is deterministic (mandatory)', async () => {
  await assertDeterministic(stack());
});
