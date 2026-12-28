import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import type { Command } from 'commander';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, workloadsOf } from '@genara-io/plugin-testing';
import { connect, SPEC, stack } from './fixture';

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
    expect(pack).toContain('.option("--out <out>", "archive file")');
    expect(pack).toContain('.option("--spec <file>", "the specification")');
    expect(pack).toContain('.option("--level <number>", "compression level", parseNumber)');
    expect(pack).toContain('.option("--dry-run", "write nothing")');
    // A command of its own takes a switch alone: leaving it out is its opposite.
    expect(pack).not.toContain('--no-dry-run');
    expect(pack).toContain('.option("--weights <number...>", "one per file", collect(parseNumber))');
    expect(pack).toContain('"dryRun": options["dryRun"]');
    expect(store.read('services/tool-cli/src/handlers/plugin-pack.ts')).toContain('export async function pluginPack(args: PluginPackArgs)');
    expect(store.read('services/tool-cli/src/types.ts')).toContain('level?: number;');
    expect(store.read('services/tool-cli/src/commands/run.ts')).toContain('["run"]');
    expect(store.read('services/tool-cli/src/commands/plugin.ts')).toContain(`.addHelpText('after', "\\nExamples:\\n  tool plugin")`);
    expect(store.read('services/tool-cli/src/transport.ts')).toBeNull();
  });

  test('a command that starts with a digit or is a word of the language keeps its name, its handler gets a valid one', async () => {
    const add = (id: string, word: string) => ({ [id]: { id, serviceId: 'cli', name: `genara ${word}`, method: 'POST', path: `/${word}` } });
    const store = await render({ ...SPEC, endpoints: { ...SPEC.endpoints, ...add('x1', '2fa'), ...add('x2', 'delete') } } as never);
    expect(store.read('services/tool-cli/src/handlers/2fa.ts')).toContain('export async function _2fa(args: _2faArgs)');
    expect(store.read('services/tool-cli/src/commands/2fa.ts')).toContain('commandFor(program, ["2fa"])');
    expect(store.read('services/tool-cli/src/handlers/delete.ts')).toContain('export async function delete_(args: DeleteArgs)');
  });

  test('a list without a service writes no command line service', async () => {
    const store = await render({ ...SPEC, plugins: [{ ...(SPEC.plugins as unknown as object[])[0]!, appliesTo: [] }] as never });
    expect(store.read('services/tool-cli/package.json')).toBeNull();
    expect(store.read('services/shop-cli/package.json')).toBeNull();
  });
});

describe('a service whose function calls another service', () => {
  test('maps collection, item and action routes to nouns and verbs', async () => {
    const store = await render();
    const files = store.list().filter((path) => path.startsWith('services/shop-cli/src/commands/')).sort();
    expect(files).toEqual(['orders-cancel.ts', 'orders-create.ts', 'orders-get.ts', 'orders-list.ts', 'orders-update.ts', 'shops-list.ts'].map((file) => `services/shop-cli/src/commands/${file}`));
    const create = store.read('services/shop-cli/src/commands/orders-create.ts')!;
    expect(create).toContain('.requiredOption("--shop <shop>", "id of the shop")');
    expect(create).toContain('.option("--items <items...>", "Item ids")');
    // A change sends false with --no-x, which is not leaving x out: hidden in help, named in the switch's line.
    const update = store.read('services/shop-cli/src/commands/orders-update.ts')!;
    expect(update).toContain("import { Option, type Command } from 'commander';");
    expect(update).toContain('.option("--paid", "whether it is paid; --no-paid sets it to false")');
    expect(update).toContain('.addOption(new Option("--no-paid").hideHelp())');
    expect(create).toContain('.requiredOption("--total <number>", "Total amount", parseNumber)');
    expect(create).toContain('path: `/shop-service/${encodeURIComponent(String(args["shop"]))}/orders`');
    expect(create).toContain('body: { "total": args["total"], "items": args["items"] }');
    const cancel = store.read('services/shop-cli/src/commands/orders-cancel.ts')!;
    expect(cancel).toContain('.argument("<id>", "id of the order")');
    expect(cancel).toContain('body: args["data"]');
    expect(store.read('services/shop-cli/src/handlers/orders-get.ts')).toBeNull();
    expect(store.read('services/shop-cli/src/transport.ts')).toContain('SHOP_CLI_API_URL');
    expect(store.read('services/shop-cli/tests/commands.test.ts')).toContain('"path":"/shop-service/x/orders/x/cancel"');
  });

  test('a prefix gives one executable per first word', async () => {
    const plugins = [{ ...(SPEC.plugins as unknown as object[])[0]!, configuration: { rules: {}, options: { binPrefix: 'shop' } } }];
    const store = await render({ ...SPEC, plugins } as never);
    expect(JSON.parse(store.read('services/shop-cli/package.json')!).bin).toEqual({ 'shop-orders': 'dist/bin/orders.js', 'shop-shops': 'dist/bin/shops.js' });
    expect(store.read('services/shop-cli/src/bin/orders.ts')).toContain('await run(["orders", ...process.argv.slice(2)]);');
  });
});

describe('options', () => {
  test('the dispatcher is the prefix itself; a variant is a second client under one more word', async () => {
    const options = { binPrefix: 'shop', dispatcher: 'tool-cli', variants: ['shop-cloud=shop-cli:cloud'] };
    const plugins = [{ ...(SPEC.plugins as unknown as object[])[0]!, configuration: { rules: {}, options } }];
    const store = await render({ ...SPEC, plugins } as never);
    expect(JSON.parse(store.read('services/tool-cli/package.json')!).bin).toEqual({ shop: 'dist/main.js' });
    expect(store.list().some((path) => path.startsWith('services/tool-cli/src/bin/'))).toBe(false);
    expect(JSON.parse(store.read('services/shop-cli/package.json')!).bin).toEqual({ 'shop-orders': 'dist/bin/orders.js', 'shop-shops': 'dist/bin/shops.js' });
    expect(JSON.parse(store.read('services/shop-cloud/package.json')!).bin).toEqual({ 'shop-cloud': 'dist/bin/cloud.js' });
    expect(store.read('services/shop-cloud/src/commands/cloud-orders-list.ts')).toContain('commandFor(program, ["cloud","orders","list"])');
    expect(store.read('services/shop-cloud/src/types.ts')).toContain('export interface CloudOrdersListArgs');
    expect(store.read('services/shop-cloud/src/transport.ts')).toContain('SHOP_CLOUD_API_URL');
  });

  test('a variant named as its client puts that client under the word; the other variants are unchanged', async () => {
    const options = { binPrefix: 'shop', dispatcher: 'tool-cli', variants: ['shop-cli=shop-cli:local', 'shop-cloud=shop-cli:cloud'] };
    const plugins = [{ ...(SPEC.plugins as unknown as object[])[0]!, configuration: { rules: {}, options } }];
    const store = await render({ ...SPEC, plugins } as never);
    expect(JSON.parse(store.read('services/shop-cli/package.json')!).bin).toEqual({ 'shop-local': 'dist/bin/local.js' });
    expect(store.read('services/shop-cli/src/commands/local-orders-list.ts')).toContain('commandFor(program, ["local","orders","list"])');
    expect(store.read('services/shop-cloud/src/commands/cloud-orders-list.ts')).toContain('commandFor(program, ["cloud","orders","list"])');
  });
});

describe('workloads', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const grouped = ({ groups = [], ...options }: Record<string, unknown> & { groups?: { name: string; serviceIds: string[] }[] }) =>
    ({
      ...SPEC,
      workloads: workloadsOf(groups),
      services: { ...SPEC.services, srv: { id: 'srv', name: 'tool-serve', baseUrl: '/tool-serve', createdAt: at, updatedAt: at }, own: { id: 'own', name: 'tool-extra', baseUrl: '/tool-extra', createdAt: at, updatedAt: at } },
      endpoints: { ...SPEC.endpoints, s1: { id: 's1', serviceId: 'srv', name: 'genara serve', method: 'POST', path: '/serve', description: 'Serves the app.' }, o1: { id: 'o1', serviceId: 'own', name: 'genara extra', method: 'POST', path: '/extra', description: 'An extension.' } },
      plugins: [{ ...(SPEC.plugins as unknown as object[])[0]!, appliesTo: ['cli', 'shop', 'srv', 'own'].map((id) => ({ type: 'service', id })), configuration: { rules: {}, options: { ...options } } }],
    }) as never;

  test('the services of a workload are one app with the commands of all of them; the rest stay apps of their own', async () => {
    const store = await render(grouped({ binPrefix: 'tool', dispatcher: 'tool', groups: [{ name: 'tool', serviceIds: ['cli', 'srv'] }] }));
    const files = store.list();
    expect(files.some((path) => path.startsWith('services/tool-cli/') || path.startsWith('services/tool-serve/'))).toBe(false);
    expect(JSON.parse(store.read('services/tool/package.json')!)).toMatchObject({ name: 'tool', bin: { tool: 'dist/main.js' } });
    expect(store.read('services/tool/src/commands/serve.ts')).not.toBeNull();
    expect(store.read('services/tool/src/commands/run.ts')).not.toBeNull();
    expect(store.read('services/tool/src/handlers/serve.ts')).not.toBeNull();
    expect(JSON.parse(store.read('services/tool-extra/package.json')!).bin).toEqual({ 'tool-extra': 'dist/bin/extra.js' });
  });

  test('a workload takes only the services in scope; a workload without one is no app', async () => {
    const store = await render(grouped({ groups: [{ name: 'one', serviceIds: ['cli', 'api'] }, { name: 'none', serviceIds: ['gone'] }] }));
    expect(store.read('services/one/src/commands/run.ts')).not.toBeNull();
    expect(store.list().some((path) => path.startsWith('services/one/src/commands/orders'))).toBe(false);
    expect(store.list().some((path) => path.startsWith('services/none/'))).toBe(false);
    expect(store.read('services/tool-serve/src/commands/serve.ts')).not.toBeNull();
  });
});

describe('the program', () => {
  test('setup runs after the commands; a command can hold subcommands; a failure is reported', async () => {
    const store = await render();
    expect(store.read('services/tool-cli/src/setup.ts')).toContain('export function setup(program: Command): void');
    const program = store.read('services/tool-cli/src/program.ts')!;
    expect(program.indexOf('setup(program);')).toBeGreaterThan(program.indexOf('registerRun(program);'));
    // Run the rendered app: commander resolves from this plugin's node_modules.
    const dir = mkdtempSync(join(import.meta.dir, '.app-'));
    try {
      for (const path of store.list().filter((file) => file.startsWith('services/tool-cli/'))) {
        const target = join(dir, path.slice('services/tool-cli/'.length));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, store.read(path)!);
      }
      // A handler is empty until somebody writes it; one that fails shows what the program does then.
      const handler = join(dir, 'src/handlers/plugin-pack.ts');
      expect(readFileSync(handler, 'utf8')).toMatch(/Promise<void> \{\}\n$/);
      writeFileSync(handler, readFileSync(handler, 'utf8').replace(/\{\}\n$/, "{\n  throw new Error('no folder');\n}\n"));
      const program = (await import(join(dir, 'src/program.ts'))) as {
        run: (argv: string[]) => Promise<void>;
        collect: (parse: (value: string) => unknown) => (value: string, previous: unknown[] | undefined) => unknown[];
        parseJson: (value: string) => unknown;
        parseNumber: (value: string) => number;
      };
      const { run } = program;
      // A list option collects its values parsed; a JSON array is the whole list.
      expect(program.collect(program.parseNumber)('3', [1])).toEqual([1, 3]);
      expect(program.collect(program.parseJson)('[{"a":1},{"b":2}]', undefined)).toEqual([{ a: 1 }, { b: 2 }]);
      const errors: string[] = [];
      const error = console.error;
      console.error = (message: string) => errors.push(message);
      try {
        await run(['plugin']);
        await run(['plugin', 'pack', './x']);
      } finally {
        console.error = error;
      }
      expect(errors).toEqual(['no folder']);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

describe('a path parameter in the help', () => {
  test('says whose id it is when the model does not describe it', async () => {
    const { describeParam } = await import('../src/model');
    expect(describeParam('projectId', 'service')).toBe('id of the project');
    expect(describeParam('id', 'cron-job')).toBe('id of the cron job');
    expect(describeParam('ownerUserId', 'x')).toBe('id of the owner user');
    expect(describeParam('slug', 'x')).toBe('slug');
  });
});

describe('the groups of a client', () => {
  test('describe themselves by what their list command lists and their verbs', async () => {
    const { describeGroups } = await import('../src/model');
    const command = (words: string[], description: string) => ({ words, description, file: words.join('-'), symbol: 's', argsType: 'S', details: '', arguments: [], options: [] });
    expect(describeGroups([command(['services', 'list'], 'list the services of a project'), command(['services', 'get'], 'show a service'), command(['access-control', 'matrix'], 'show who may call what'), command(['star', 'create'], 'star a project'), command(['star', 'delete'], 'unstar a project')])).toEqual([
      { words: ['services'], description: 'the services of a project: list, get' },
      { words: ['access-control'], description: 'show who may call what: matrix' },
      { words: ['star'], description: 'create, delete' },
    ]);
  });

  test('leave a word with groups below it to its package: one command of it does not describe it', async () => {
    const { describeGroups } = await import('../src/model');
    const command = (words: string[], description: string) => ({ words, description, file: words.join('-'), symbol: 's', argsType: 'S', details: '', arguments: [], options: [] });
    expect(describeGroups([command(['cloud', 'search'], 'search a project'), command(['cloud', 'services', 'list'], 'list the services')])).toEqual([
      { words: ['cloud'], description: '' },
      { words: ['cloud', 'services'], description: 'the services: list' },
    ]);
  });

  test('a body field keeps its whole name as the flag, but for project, service and database; a query filter takes the flag of a path parameter', async () => {
    const { buildClientCommand } = await import('../src/model');
    const field = (id: string, parent: string, name: string) => ({ id, parentDataTypeId: parent, name, dataTypeId: 'STRING', isPredefinedDataType: true, isArray: false, isRequired: false, description: 'an option of x', createdAt: id });
    const spec = { dataTypes: {}, services: {}, endpoints: {}, fields: { a: field('a', 'body', 'serviceId'), b: field('b', 'body', 'bodyDatatypeId'), c: field('c', 'query', 'entityId'), d: field('d', 'body', 'databaseIds') } } as never;
    const command = buildClientCommand(spec, { id: 'e', serviceId: 's', name: 'createThing', method: 'POST', path: '/:projectId/things', bodyDatatypeId: 'body', queryParamDatatypeId: 'query' } as never, 'project-service', '/project-service');
    expect(command.options.map((input) => [input.key, input.flag])).toEqual(expect.arrayContaining([['serviceId', 'service'], ['bodyDatatypeId', 'body-datatype-id'], ['entityId', 'entity'], ['databaseIds', 'databases']]));
    // The path parameter :service holds --service, so the body field serviceId keeps --service-id.
    const nested = buildClientCommand(spec, { id: 'e', serviceId: 's', name: 'createThing', method: 'POST', path: '/:projectId/services/:service/things', bodyDatatypeId: 'body' } as never, 'project-service', '/project-service');
    expect(nested.options.map((input) => [input.key, input.flag])).toEqual(expect.arrayContaining([['service', 'service'], ['serviceId', 'service-id']]));
  });

  test('take the earliest of adjacent path words the endpoint name mentions as the noun', async () => {
    const { buildClientCommand } = await import('../src/model');
    const spec = { dataTypes: {}, services: {}, endpoints: {} } as never;
    const words = (name: string, method: string, path: string) => buildClientCommand(spec, { id: 'e', serviceId: 's', name, method, path } as never, 'project-service', '/project-service').words;
    expect(words('replaceAccessControl', 'PUT', '/:projectId/access-control/entries/bulk')).toEqual(['access-control', 'replace']);
    expect(words('removeAccessControl', 'DELETE', '/:projectId/access-control/entries/:id')).toEqual(['access-control', 'remove']);
    expect(words('canDeleteEndpoint', 'GET', '/:projectId/services/:serviceId/endpoints/:id/can-delete')).toEqual(['endpoints', 'can-delete']);
  });
});

describe('the calls of a client', () => {
  const endpoint = (id: string, serviceId: string, name: string, method: string, path: string) => ({ [id]: { id, serviceId, name, method, path } });
  const spec = {
    services: { cli: { id: 'cli', name: 'cli' }, other: { id: 'other', name: 'other-cli' }, api: { id: 'api', name: 'shop-service', baseUrl: '/shop-service' }, bill: { id: 'bill', name: 'billing-service' } },
    endpoints: {
      ...endpoint('own', 'cli', 'sync', 'POST', '/sync'),
      ...endpoint('app', 'other', 'pack', 'POST', '/pack'),
      ...endpoint('a', 'api', 'listOrders', 'GET', '/:shopId/orders'),
      ...endpoint('b', 'api', 'discardOrderDraft', 'DELETE', '/:shopId/orders/:id/draft'),
      ...endpoint('c', 'api', 'duplicateShop', 'POST', '/:shopId/duplicate'),
      ...endpoint('d', 'bill', 'listInvoices', 'GET', '/invoices'),
    },
    functions: { f: { id: 'f', serviceId: 'cli', name: 'Shop as commands' }, g: { id: 'g', serviceId: 'api', name: 'count' } },
    dataTypes: {},
    fields: {},
  };
  const wordsOf = async (connections: object, renamed: string[] = []) => {
    const { buildApps, parseWords } = await import('../src/model');
    const apps = buildApps({ ...spec, connections } as never, ['cli', 'other'], [], [], parseWords(renamed));
    return Object.fromEntries(apps.map((app) => [app.name, app.commands.map((command) => command.words.join(' '))]));
  };

  test('are the endpoints its function is connected with, the service with most of them first, others under the words an option names', async () => {
    expect(await wordsOf(connect('f', ['a', 'c', 'd']), ['shop-service:duplicateShop=shops duplicate', 'nothing'])).toEqual({ cli: ['sync', 'shops duplicate', 'orders list', 'invoices list'], 'other-cli': ['pack'] });
    expect(await wordsOf(connect('f', ['d', 'a']))).toMatchObject({ cli: ['sync', 'invoices list', 'orders list'] });
  });

  test('are never another app in scope, nor what a command or the function of another service calls', async () => {
    const fromCommand = { x: { id: 'x', from: { type: 'endpoint', id: 'own' }, to: { type: 'endpoint', id: 'a' } } };
    expect(await wordsOf({ ...(connect('f', ['app']) as object), ...(connect('g', ['d']) as object), ...fromCommand })).toEqual({ cli: ['sync'], 'other-cli': ['pack'] });
    expect(await wordsOf({})).toEqual({ cli: ['sync'], 'other-cli': ['pack'] });
  });
});

describe('help that needs no second look', () => {
  const setup = (options: object, extra: object = {}) =>
    render({ ...SPEC, ...extra, plugins: [{ ...(SPEC.plugins as unknown as object[])[0]!, configuration: { rules: {}, options: { ...options } } }] } as never);

  const load = async (store: MemoryStore, app: string, use: (program: { buildProgram: () => Command; run: (argv: string[]) => Promise<void> }, dir: string) => Promise<void>) => {
    const dir = mkdtempSync(join(import.meta.dir, '.app-'));
    try {
      for (const path of store.list().filter((file) => file.startsWith(`services/${app}/`))) {
        const target = join(dir, path.slice(`services/${app}/`.length));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, store.read(path)!);
      }
      await use(await import(join(dir, 'src/program.ts')), dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const group = (program: Command, word: string): Command => program.commands.find((command) => command.name() === word)!;

  test('a group names what each command must be given, and so does the usage of a command', async () => {
    await load(await setup({}), 'shop-cli', async ({ buildProgram }) => {
      const orders = group(buildProgram(), 'orders');
      expect(orders.helpInformation()).toMatch(/\n {2}create --shop <shop> --total <number> \[options\]\n {20,}createOrder\n/);
      expect(orders.helpInformation()).toContain('\n  get --shop <shop> [options] <id>  ');
      expect(group(orders, 'create').helpInformation()).toStartWith('Usage: shop-cli orders create --shop <shop> --total <number> [options]\n');
    });
  });

  test('an option of the context comes from the environment, and leaves the help while the variable is set', async () => {
    const store = await setup({ context: ['shop=TEST_SHOP_ID'] });
    await load(store, 'shop-cli', async ({ buildProgram, run }, dir) => {
      expect(group(buildProgram(), 'orders').helpInformation()).toContain('get --shop <shop> [options] <id>');
      const { setTransport, setPrinter } = await import(join(dir, 'src/transport.ts'));
      const paths: string[] = [];
      setPrinter(() => undefined);
      setTransport(async (request: { path: string }) => void paths.push(request.path));
      process.env.TEST_SHOP_ID = 's 1';
      try {
        const orders = group(buildProgram(), 'orders');
        expect(orders.helpInformation()).toContain('get [options] <id>');
        expect(group(orders, 'get').helpInformation()).not.toContain('--shop');
        await run(['orders', 'get', 'o1']);
        await run(['orders', 'get', 'o1', '--shop', 's2']);
      } finally {
        delete process.env.TEST_SHOP_ID;
      }
      expect(paths).toEqual(['/shop-service/s%201/orders/o1', '/shop-service/s2/orders/o1']);
    });
  });

  test('the own commands of a service join its calls; one with the words of a call replaces it', async () => {
    const endpoints = {
      ...SPEC.endpoints,
      e1: { ...(SPEC.endpoints as Record<string, object>).e1, serviceId: 'shop' },
      e2: { id: 'e2', serviceId: 'shop', name: 'cancel', method: 'POST', path: '/orders/cancel', description: 'Asks first, then cancels.' },
    };
    const store = await setup({}, { endpoints });
    expect(store.read('services/shop-cli/src/commands/plugin-pack.ts')).toContain("from '../handlers/plugin-pack.js'");
    expect(store.read('services/shop-cli/src/commands/orders-cancel.ts')).toContain("from '../handlers/orders-cancel.js'");
    expect(store.read('services/shop-cli/src/commands/orders-get.ts')).toContain("from '../transport.js'");
    expect(store.read('services/shop-cli/src/handlers/orders-get.ts')).toBeNull();
    const test = store.read('services/shop-cli/tests/commands.test.ts')!;
    expect(test).toContain('["orders","cancel"]');
    expect(test).not.toContain('orders/x/cancel');
    await load(store, 'shop-cli', async ({ buildProgram }) => expect(buildProgram().commands.map((command) => command.name()).sort()).toEqual(['orders', 'plugin', 'shops']));
  });
});
