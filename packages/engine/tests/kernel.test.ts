import { describe, expect, it } from 'bun:test';
import { pluginManifestV2Schema, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import type { PluginModule } from '@genara-io/plugin-sdk';
import { orderPlugins, validateStack } from '../src/kernel/order';
import { applyStack, generateStack, type LoadedPlugin } from '../src/kernel/apply';
import { MemoryStore } from '../src/kernel/memory-store';
import { assertDeterministic, diffSnapshots, stubSpec } from './fixtures/harness';

const manifest = (partial: Partial<PluginManifestV2> & { id: string }): PluginManifestV2 =>
  pluginManifestV2Schema.parse({
    manifestVersion: 2,
    version: '1.0.0',
    displayName: partial.id,
    description: 'test plugin',
    vendor: 'Genara',
    engines: { genara: '^2.0.0' },
    main: 'dist/plugin.js',
    target: 'project',
    ...partial,
  });

const plugin = (
  id: string,
  apply: PluginModule['apply'],
  partial: Partial<PluginManifestV2> = {},
): LoadedPlugin => ({ manifest: manifest({ id, ownedPaths: ['**'], ...partial }), module: { apply } });

const base = plugin('genara/base', async (ctx) => {
  await ctx.workspace.write('OVERVIEW.md', '# generated\n');
  await ctx.workspace.write('src/app.ts', 'export const app = 1;\n');
  await ctx.workspace.mergeJson('package.json', { name: 'generated', scripts: { test: 'bun test' } });
});

const extender = plugin(
  'genara/extender',
  async (ctx) => {
    const overview = await ctx.workspace.read('OVERVIEW.md');
    await ctx.workspace.write('OVERVIEW.md', `${overview}extended\n`);
    await ctx.workspace.mergeJson('package.json', { scripts: { lint: 'eslint .' } });
    await ctx.workspace.write('lint.config.js', 'export default {};\n');
  },
  { dependencies: { 'genara/base': '^1.0.0' } },
);

import type { ProjectSpecification } from '@genara-io/model';

const emptySpec = {} as ProjectSpecification;

const pluginFiles = (rendered: { path: string }[]): string[] => rendered.map((file) => file.path);
const stack = (plugins: LoadedPlugin[]) => ({
  plugins,
  services: [],
  spec: stubSpec(),
  specData: emptySpec,
});

describe('orderPlugins', () => {
  it('orders root to leaf with a lexicographic tie-break', () => {
    const c = manifest({ id: 'genara/c', dependencies: { 'genara/a': '^1.0.0' } });
    const b = manifest({ id: 'genara/b', dependencies: { 'genara/a': '^1.0.0' } });
    const a = manifest({ id: 'genara/a' });
    expect(orderPlugins([c, b, a]).ordered).toEqual(['genara/a', 'genara/b', 'genara/c']);
  });

  it('orders soft extends after the target when it is present', () => {
    const soft = manifest({ id: 'genara/soft', extends: { 'genara/zz': '^1.0.0' } });
    const target = manifest({ id: 'genara/zz' });
    expect(orderPlugins([soft, target]).ordered).toEqual(['genara/zz', 'genara/soft']);
    expect(orderPlugins([soft]).ordered).toEqual(['genara/soft']);
  });

  it('reports a cycle instead of guessing', () => {
    const left = manifest({ id: 'genara/left', dependencies: { 'genara/right': '^1.0.0' } });
    const right = manifest({ id: 'genara/right', dependencies: { 'genara/left': '^1.0.0' } });
    const result = orderPlugins([left, right]);
    expect(result.ordered).toEqual([]);
    expect(result.errors[0]).toContain('cycle');
  });
});

describe('validateStack', () => {
  it('flags missing hard dependencies, engine mismatches and conflicts', () => {
    const needy = manifest({ id: 'genara/needy', dependencies: { 'genara/absent': '^1.0.0' } });
    const oldEngine = manifest({ id: 'genara/old', engines: { templify: '^1.0.0' } });
    const first = manifest({ id: 'genara/first', conflictsWith: ['genara/second'] });
    const second = manifest({ id: 'genara/second' });

    const errors = validateStack([needy, oldEngine, first, second]);
    expect(errors.some((error) => error.includes('missing hard dependency'))).toBe(true);
    expect(errors.some((error) => error.includes('needs engine'))).toBe(true);
    expect(errors.some((error) => error.includes('conflicts with'))).toBe(true);
  });

  it('flags a version outside a declared range', () => {
    const dep = manifest({ id: 'genara/dep', version: '2.0.0' });
    const user = manifest({ id: 'genara/user', dependencies: { 'genara/dep': '^1.0.0' } });
    const errors = validateStack([dep, user]);
    expect(errors.some((error) => error.includes('stack has 2.0.0'))).toBe(true);
  });
});

// The two range checks a stack has to pass before anything renders. Both name the version the
// stack actually has, because "needs ^2.0.0" alone leaves the operator guessing.
describe('validateStack — the ranges', () => {
  // engines.spec is optional AND only checked when the host knows its own spec version:
  // a host that does not say must not reject every plugin that declares one.
  it('checks the spec engine only when both sides state one', () => {
    const needsSpec = manifest({ id: 'genara/a', engines: { genara: '^2.0.0', spec: '^7.0.0' } });

    expect(validateStack([needsSpec], { engineVersion: '2.0.0', specVersion: '8.0.0' })).toEqual([
      'genara/a: needs spec ^7.0.0, this project is 8.0.0',
    ]);
    expect(validateStack([needsSpec], { engineVersion: '2.0.0', specVersion: '7.2.0' })).toEqual([]);
    // No specVersion from the host: nothing to compare against.
    expect(validateStack([needsSpec], { engineVersion: '2.0.0' })).toEqual([]);
  });

  it('names the version the stack has when a hard dependency is too old', () => {
    const base = manifest({ id: 'genara/base', version: '1.0.0' });
    const needs = manifest({
      id: 'genara/needs',
      dependencies: { 'genara/base': '^2.0.0' },
    });

    expect(validateStack([base, needs], { engineVersion: '2.0.0' })).toEqual([
      'genara/needs: needs genara/base ^2.0.0, stack has 1.0.0',
    ]);
  });

  // A soft extends target that is ABSENT is fine -- that is what makes it soft. Present but
  // out of range is not.
  it('accepts an absent extends target and rejects a mismatched one', () => {
    const soft = manifest({ id: 'genara/soft', extends: { 'genara/base': '^2.0.0' } });

    expect(validateStack([soft], { engineVersion: '2.0.0' })).toEqual([]);
    expect(
      validateStack([manifest({ id: 'genara/base', version: '1.0.0' }), soft], {
        engineVersion: '2.0.0',
      }),
    ).toEqual(['genara/soft: extends genara/base ^2.0.0, stack has 1.0.0']);
  });
});

describe('applyStack', () => {
  it('lets a later plugin modify an earlier file and records both sides', async () => {
    const result = await applyStack(stack([extender, base]));
    expect(result.errors).toEqual([]);
    expect(result.ordered).toEqual(['genara/base', 'genara/extender']);

    const overview = result.rendered.find((file) => file.path === 'OVERVIEW.md');
    expect(overview?.content).toBe('# generated\nextended\n');
    expect(overview?.pluginId).toBe('genara/extender');

    expect(result.reports['genara/base']?.created).toContain('OVERVIEW.md');
    expect(result.reports['genara/extender']?.modified).toContain('OVERVIEW.md');
    expect(result.reports['genara/extender']?.created).toEqual(['lint.config.js']);
  });

  it('merges package.json key-level across plugins', async () => {
    const result = await applyStack(stack([base, extender]));
    const pkg = JSON.parse(result.rendered.find((file) => file.path === 'package.json')!.content);
    expect(pkg.scripts).toEqual({ test: 'bun test', lint: 'eslint .' });
  });

  it('exposes earlier reports through ctx.plugins', async () => {
    const observer = plugin(
      'genara/observer',
      async (ctx) => {
        const info = ctx.plugins.get('genara/base');
        await ctx.workspace.write('observed.txt', (info?.report?.created ?? []).join('\n'));
      },
      { dependencies: { 'genara/base': '^1.0.0' } },
    );
    const result = await applyStack(stack([observer, base]));
    const observed = result.rendered.find((file) => file.path === 'observed.txt');
    expect(observed?.content).toContain('OVERVIEW.md');
  });

  it('runs target:service plugins once per service, in spec order', async () => {
    const perService = plugin(
      'genara/svc',
      async (ctx) => {
        await ctx.workspace.write(`services/${ctx.serviceId}/marker.txt`, ctx.serviceId ?? '');
      },
      { target: 'service' },
    );
    const result = await applyStack({
      plugins: [perService],
      services: [{ id: 'alpha' }, { id: 'beta' }],
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(pluginFiles(result.rendered)).toEqual([
      'services/alpha/marker.txt',
      'services/beta/marker.txt',
    ]);
  });

  const markerPerService = (id: string) =>
    plugin(
      id,
      async (ctx) => {
        await ctx.workspace.write(`services/${ctx.serviceId}/${id}.txt`, ctx.serviceId ?? '');
      },
      { target: 'service' },
    );

  it('runs a scoped service plugin only on the services it is installed for', async () => {
    const result = await applyStack({
      plugins: [markerPerService('genara/scoped')],
      services: [{ id: 'alpha' }, { id: 'beta' }, { id: 'gamma' }],
      serviceScope: { 'genara/scoped': ['alpha', 'gamma'] },
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(pluginFiles(result.rendered)).toEqual([
      'services/alpha/genara/scoped.txt',
      'services/gamma/genara/scoped.txt',
    ]);
  });

  // The column's own default: PluginInstallation.serviceIds starts empty and means "all".
  it('treats an empty scope as every service', async () => {
    const result = await applyStack({
      plugins: [markerPerService('genara/unscoped')],
      services: [{ id: 'alpha' }, { id: 'beta' }],
      serviceScope: { 'genara/unscoped': [] },
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(pluginFiles(result.rendered)).toHaveLength(2);
  });

  it('leaves a scoped-out service plugin in the order without running it', async () => {
    const result = await applyStack({
      plugins: [markerPerService('genara/elsewhere')],
      services: [{ id: 'alpha' }],
      serviceScope: { 'genara/elsewhere': ['beta'] },
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(result.ordered).toEqual(['genara/elsewhere']);
    expect(pluginFiles(result.rendered)).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('ignores a scope on a project-target plugin', async () => {
    const result = await applyStack({
      plugins: [base],
      services: [{ id: 'alpha' }],
      serviceScope: { 'genara/base': ['beta'] },
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(pluginFiles(result.rendered)).toContain('OVERVIEW.md');
  });

  const replicasOption = {
    contributes: { options: [{ kind: 'number', key: 'replicas', label: 'Replicas', default: 1, min: 1, max: 9 }] },
  } as Partial<PluginManifestV2>;
  const replicasSeen = (id: string, seen: Record<string, unknown>) =>
    plugin(
      id,
      async (ctx) => {
        seen[ctx.serviceId ?? 'project'] = ctx.config.options.replicas;
      },
      { target: 'service', ...replicasOption },
    );
  const specWith = (plugins: unknown[]) => ({ plugins } as unknown as ProjectSpecification);

  it('reads the project config from the spec reference and layers the service override on top', async () => {
    const seen: Record<string, unknown> = {};
    await applyStack({
      plugins: [replicasSeen('genara/sized', seen)],
      services: [{ id: 'alpha' }, { id: 'beta' }],
      spec: stubSpec(),
      specData: specWith([
        {
          id: 'genara/sized',
          version: '1.0.0',
          enabled: true,
          configuration: { options: { replicas: 2 } },
          serviceIds: [],
          serviceConfiguration: { beta: { options: { replicas: 5 } } },
        },
      ]),
    });
    expect(seen).toEqual({ alpha: 2, beta: 5 });
  });

  it('falls back to manifest defaults without a reference, and lets an explicit config win over one', async () => {
    const defaults: Record<string, unknown> = {};
    await applyStack({
      plugins: [replicasSeen('genara/sized', defaults)],
      services: [{ id: 'alpha' }],
      spec: stubSpec(),
      specData: emptySpec,
    });
    expect(defaults).toEqual({ alpha: 1 });

    const explicit: Record<string, unknown> = {};
    const loaded = replicasSeen('genara/sized', explicit);
    await applyStack({
      plugins: [{ ...loaded, config: { options: { replicas: 7 } } }],
      services: [{ id: 'alpha' }],
      spec: stubSpec(),
      specData: specWith([
        { id: 'genara/sized', version: '1.0.0', enabled: true, configuration: { options: { replicas: 2 } }, serviceIds: [] },
      ]),
    });
    expect(explicit).toEqual({ alpha: 7 });
  });

  it('gives a project-target plugin the reference config, and every service\'s resolved one beside it', async () => {
    const seen: Record<string, unknown> = {};
    await applyStack({
      plugins: [
        plugin(
          'genara/sized',
          async (ctx) => {
            seen.project = ctx.config.options.replicas;
            seen.perService = Object.fromEntries(
              Object.entries(ctx.serviceConfig).map(([id, config]) => [id, config.options.replicas]),
            );
          },
          replicasOption,
        ),
      ],
      services: [{ id: 'alpha' }, { id: 'beta' }],
      spec: stubSpec(),
      specData: specWith([
        {
          id: 'genara/sized',
          version: '1.0.0',
          enabled: true,
          configuration: { options: { replicas: 3 } },
          serviceIds: [],
          serviceConfiguration: { alpha: { options: { replicas: 9 } } },
        },
      ]),
    });
    expect(seen).toEqual({ project: 3, perService: { alpha: 9, beta: 3 } });
  });

  it('aborts the stack when a plugin throws', async () => {
    const broken = plugin('genara/broken', (ctx) => {
      ctx.log('warn', 'about to fail');
      throw new Error('boom');
    });
    const result = await applyStack(stack([base, broken]));
    expect(result.errors.some((error) => error.includes('genara/broken: apply failed'))).toBe(true);
    expect(result.rendered).toEqual([]);
    expect(result.reports['genara/broken']?.log).toEqual(['warn: about to fail']);
  });
});

describe('applyStack — ownedPaths', () => {
  const dependent = (id: string, apply: PluginModule['apply'], ownedPaths: string[]) =>
    plugin(id, apply, { ownedPaths, dependencies: { 'genara/base': '^1.0.0' } });

  it('lets a plugin write a shared file it declares', async () => {
    const merger = dependent(
      'genara/merger',
      (ctx) => ctx.workspace.mergeJson('package.json', { scripts: { lint: 'eslint .' } }),
      ['package.json'],
    );
    expect((await applyStack(stack([base, merger]))).errors).toEqual([]);
  });

  it('aborts on a created file outside ownedPaths, naming plugin and path', async () => {
    const neighbour = dependent('genara/neighbour', (ctx) => ctx.workspace.write('src/apps.ts', ''), ['src/app']);
    const result = await applyStack(stack([base, neighbour]));
    expect(result.errors).toEqual(['genara/neighbour: touched src/apps.ts outside its ownedPaths']);
    expect(result.rendered).toEqual([]);
  });

  it('aborts on modifying a file it does not own', async () => {
    const editor = dependent('genara/editor', (ctx) => ctx.workspace.write('OVERVIEW.md', 'x\n'), ['src/*.ts']);
    const result = await applyStack(stack([base, editor]));
    expect(result.errors).toEqual(['genara/editor: touched OVERVIEW.md outside its ownedPaths']);
  });

  it('aborts on deleting a foreign file', async () => {
    const remover = dependent('genara/remover', (ctx) => ctx.workspace.delete('src/app.ts'), ['docs/**']);
    const result = await applyStack(stack([base, remover]));
    expect(result.errors).toEqual(['genara/remover: touched src/app.ts outside its ownedPaths']);
  });

  it('rejects every write from a plugin that declares nothing', async () => {
    const silent = plugin('genara/silent', (ctx) => ctx.workspace.write('a.md', ''), { ownedPaths: [] });
    expect((await applyStack(stack([silent]))).errors).toEqual(['genara/silent: touched a.md outside its ownedPaths']);
  });
});

describe('applyStack — plugins built before 0.3.0', () => {
  it('still hands them specDiff null, which they read as a full render', async () => {
    const seen: unknown[] = [];
    const legacy = plugin('genara/legacy', (ctx) => {
      seen.push((ctx as unknown as { specDiff: unknown }).specDiff);
    });
    await applyStack(stack([legacy]));
    expect(seen).toEqual([null]);
  });
});

describe('generateStack — spec snapshot', () => {
  it('writes the spec next to the rendered files', async () => {
    const store = new MemoryStore();
    const specData = { name: 'a', slug: 'a' } as ProjectSpecification;
    await generateStack(store, { ...stack([base]), specData });
    expect(JSON.parse(store.read('.genara/spec.json')!)).toEqual(specData);
  });

  it('does not advance the snapshot when the render errors', async () => {
    const broken = plugin('genara/broken', () => {
      throw new Error('boom');
    });
    const store = new MemoryStore();
    const result = await generateStack(store, stack([broken]));
    expect(result.errors.length).toBeGreaterThan(0);
    expect(store.read('.genara/spec.json')).toBeNull();
  });
});

describe('mandatory tests', () => {
  it('assertDeterministic passes for a deterministic stack', async () => {
    await assertDeterministic(stack([base, extender]));
  });

  it('assertDeterministic catches a nondeterministic plugin', async () => {
    let counter = 0;
    const flaky = plugin('genara/flaky', async (ctx) => {
      counter += 1;
      await ctx.workspace.write('flaky.txt', `run ${counter}\n`);
    });
    await expect(assertDeterministic(stack([flaky]))).rejects.toThrow('differ');
  });
});

// The view a plugin sees of the stack around it: `has` gates an optional integration, `get`
// reads what an earlier plugin wrote, `all` lists the lot. A plugin asks before it adapts, so
// a wrong answer here is a file rendered for a plugin that is not installed.
describe('ctx.plugins, the applied-stack view', () => {
  const seen: { has: boolean; got: unknown; all: string[] }[] = [];

  const observer = plugin(
    'genara/observer',
    async (ctx) => {
      seen.push({
        has: ctx.plugins.has('genara/base'),
        got: ctx.plugins.get('genara/base')?.report,
        all: ctx.plugins.all().map((entry) => entry.id),
      });
    },
    { dependencies: { 'genara/base': '^1.0.0' } },
  );

  it('answers for a plugin in the stack and for one that is not', async () => {
    seen.length = 0;

    await applyStack(stack([base, observer]));

    expect(seen[0]!.has).toBe(true);
    expect(seen[0]!.all.sort()).toEqual(['genara/base', 'genara/observer']);
  });

  it('hands over what the earlier plugin actually wrote', async () => {
    seen.length = 0;

    await applyStack(stack([base, observer]));

    expect(seen[0]!.got).toMatchObject({
      created: ['OVERVIEW.md', 'package.json', 'src/app.ts'],
    });
  });

  // Every plugin in the run is in the view from the start, but its report only appears once it
  // HAS run -- asking about a later one must not look like it produced nothing.
  it('carries no report for a plugin that has not run yet', async () => {
    const observed: unknown[] = [];
    const early = plugin('genara/early', async (ctx) => {
      observed.push(ctx.plugins.get('genara/extender')?.report);
    });

    await applyStack(stack([early, extender, base]));

    expect(observed[0]).toBeUndefined();
  });

  it('knows nothing about a plugin outside the stack', async () => {
    const asked: boolean[] = [];
    const curious = plugin('genara/curious', async (ctx) => {
      asked.push(ctx.plugins.has('genara/never-installed'));
    });

    await applyStack(stack([curious]));

    expect(asked[0]).toBe(false);
  });
});

// diffSnapshots is what the determinism badge reports with: two runs of the same stack must
// produce byte-identical trees, and when they do not, the message has to say WHICH way.
describe('diffSnapshots', () => {
  it('says nothing when both runs agree', () => {
    expect(diffSnapshots({ 'a.ts': 'x' }, { 'a.ts': 'x' })).toEqual([]);
  });

  it('names a file that only one run produced, and which one', () => {
    expect(diffSnapshots({ 'a.ts': 'x' }, {})).toEqual(['a.ts: only in first run']);
    expect(diffSnapshots({}, { 'b.ts': 'y' })).toEqual(['b.ts: only in second run']);
  });

  it('names a file whose content moved', () => {
    expect(diffSnapshots({ 'a.ts': 'x' }, { 'a.ts': 'y' })).toEqual(['a.ts: content differs']);
  });

  // Sorted, so a flaky plugin produces the same report twice and the diff is comparable.
  it('reports in a stable order', () => {
    const differences = diffSnapshots({ 'b.ts': '1', 'a.ts': '1' }, { 'a.ts': '2' });

    expect(differences).toEqual(['a.ts: content differs', 'b.ts: only in first run']);
  });
});

// ctx.log is the only channel a plugin has, and the context is built differently for a
// project-target plugin and a service-target one -- so both shapes have to carry it.
describe('ctx.log', () => {
  const logger = (id: string, partial = {}) =>
    plugin(
      id,
      async (ctx) => {
        ctx.log('info', 'hello');
        await ctx.workspace.write(`${id}.txt`, 'x');
      },
      partial,
    );

  it('collects a project-target plugin log line', async () => {
    const result = await applyStack(stack([logger('genara/p', { target: 'project' })]));

    expect(result.reports['genara/p']?.log).toEqual(['info: hello']);
  });

  it('collects it once per service for a service-target plugin', async () => {
    const result = await applyStack({
      ...stack([logger('genara/s', { target: 'service' })]),
      services: [{ id: 'svc-a' }, { id: 'svc-b' }],
    });

    expect(result.reports['genara/s']?.log).toEqual(['info: hello', 'info: hello']);
  });
});

// assertDeterministic is the badge every plugin author runs. When the stack does not even
// build, it has to say so with the errors attached -- a bare "not deterministic" would send
// the author looking in the wrong place entirely.
describe('assertDeterministic', () => {
  it('passes for a stack that renders the same tree twice', async () => {
    await expect(assertDeterministic(stack([base]))).resolves.toBeUndefined();
  });

  it('reports the stack errors when the run does not even get that far', async () => {
    const broken = plugin('genara/broken', async () => {
      throw new Error('no can do');
    });

    await expect(assertDeterministic(stack([broken]))).rejects.toThrow('no can do');
  });

  // A missing hard dependency never renders anything either, and the message names it.
  it('reports a stack that cannot be ordered at all', async () => {
    const orphan = plugin('genara/orphan', async () => {}, {
      dependencies: { 'genara/absent': '^1.0.0' },
    });

    await expect(assertDeterministic(stack([orphan]))).rejects.toThrow('genara/absent');
  });
});
