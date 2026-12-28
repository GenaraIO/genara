import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, expect, test } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertDeterministic, runStack } from '@genara-io/plugin-testing';
import { stack as commanderStack } from '../../commander/tests/fixture';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const { manifest } = parsed;

const APPS = ['services/shop-cli', 'services/tool-cli'];
const base = commanderStack();
const stack = { ...base, plugins: [...base.plugins, { manifest, module }] };

const render = async (input = stack): Promise<MemoryStore> => {
  const store = new MemoryStore();
  expect((await runStack(store, input)).errors).toEqual([]);
  return store;
};

// Inside the plugin, so that commander and the exporter are found.
const dir = mkdtempSync(join(import.meta.dir, '.app-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('adds the spec to every app of genara/commander and changes nothing else', async () => {
  const [before, after] = [await render(base), await render()];
  const changed = after.list().filter((path) => !path.startsWith('.genara/') && after.read(path) !== before.read(path)).sort();
  expect(changed).toEqual(APPS.flatMap((app) => [`${app}/package.json`, `${app}/src/program.ts`, `${app}/src/usage.ts`, `${app}/tests/usage.test.ts`]));
  const program = after.read('services/tool-cli/src/program.ts')!;
  expect(program).toContain('  setup(program);\n  addUsageSpec(program);\n  return program;');
  expect(JSON.parse(after.read('services/tool-cli/package.json')!).dependencies).toMatchObject({ commander: expect.any(String), '@usage-spec/commander': '^1.1.0' });
});

test('leaves a program of something else alone', async () => {
  const store = new MemoryStore();
  store.write('services/own/src/program.ts', 'export const program = 1;\n');
  await runStack(store, stack);
  expect(store.read('services/own/src/program.ts')).toBe('export const program = 1;\n');
  expect(store.read('services/own/src/usage.ts')).toBeNull();
});

test('renders the same twice', async () => {
  await assertDeterministic(stack);
});

test('the generated apps print their spec and pass their own tests', async () => {
  const store = await render();
  for (const path of store.list()) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), store.read(path)!);
  }
  const run = (app: string, ...args: string[]) => Bun.spawnSync([process.execPath, ...args], { cwd: join(dir, app) });
  for (const app of APPS) expect(run(app, 'test').exitCode).toBe(0);

  const spec = run('services/tool-cli', 'src/main.ts', 'plugin', 'pack', '--usage-spec').stdout.toString();
  expect(spec).toContain('bin tool-cli');
  expect(spec).toContain('cmd pack help="Builds a plugin archive."');
  expect(spec).toContain('flag --level help="compression level"');
  // Behind -- it is a value: the command runs instead, and its empty handler prints nothing.
  const command = run('services/tool-cli', 'src/main.ts', 'plugin', 'pack', '--', '--usage-spec');
  expect([command.exitCode, command.stdout.toString()]).toEqual([0, '']);
}, 60_000);
