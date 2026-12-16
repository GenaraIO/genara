import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';
import { pluginManifestV2Schema, type PluginManifestV2 } from '../src/manifest';
import type { PluginModule } from '../src/define-plugin';
import { applyStack, type LoadedPlugin } from '../src/kernel/apply';
import { syncChangeSet } from '../src/kernel/change-set';
import { transitionProject } from '../src/kernel/render-project';
import { transitionStack } from '../src/kernel/transition';
import { stubSpec } from '../src/testing/harness';

const loaded = (id: string, module: PluginModule, partial: Partial<PluginManifestV2> = {}): LoadedPlugin => ({
  manifest: pluginManifestV2Schema.parse({
    manifestVersion: 2,
    id,
    version: '1.0.0',
    displayName: id,
    description: 'test plugin',
    vendor: 'Genara',
    engines: { genara: '^2.0.0' },
    main: 'dist/plugin.js',
    target: 'project',
    ownedPaths: ['**'],
    appendPaths: ['migrations/*.sql'],
    ...partial,
  }),
  module,
});

const now = { name: 'p', slug: 'p', services: { a: { name: 'a' }, b: { name: 'b' } } } as unknown as ProjectSpecification;
const input = (plugins: LoadedPlugin[], before: ProjectSpecification | null = null) => ({
  plugins,
  before,
  spec: stubSpec(),
  specData: now,
  services: [{ id: 'a' }, { id: 'b' }],
});

const migrations = loaded('genara/migrations', {
  apply: () => undefined,
  transition: async (ctx) => {
    ctx.log('info', ctx.before ? 'step' : 'init');
    await ctx.workspace.write(`migrations/${ctx.before ? 'step' : 'init'}.sql`, `-- to ${ctx.specData.name}\n`);
  },
});

describe('transitionStack', () => {
  it('runs only plugins with a transition and hands them the old spec', async () => {
    const plain = loaded('genara/plain', { apply: () => undefined });
    const fresh = await transitionStack(input([plain, migrations]));
    expect(fresh.errors).toEqual([]);
    expect(fresh.files).toEqual([{ path: 'migrations/init.sql', content: '-- to p\n', pluginId: 'genara/migrations' }]);
    expect(fresh.reports['genara/migrations']).toEqual({ created: ['migrations/init.sql'], modified: [], deleted: [], log: ['info: init'] });
    expect(fresh.reports['genara/plain']).toBeUndefined();
    expect((await transitionStack(input([migrations], now))).files.map((file) => file.path)).toEqual(['migrations/step.sql']);
  });

  it('runs a service plugin per service in its scope, files sorted', async () => {
    const perService = loaded(
      'genara/svc',
      { apply: () => undefined, transition: (ctx) => ctx.workspace.write(`migrations/${ctx.serviceId}.sql`, 'x') },
      { target: 'service' },
    );
    expect((await transitionStack(input([perService]))).files.map((file) => file.path)).toEqual(['migrations/a.sql', 'migrations/b.sql']);
    const scoped = { ...input([perService]), serviceScope: { 'genara/svc': ['b'] } };
    expect((await transitionStack(scoped)).files.map((file) => file.path)).toEqual(['migrations/b.sql']);
  });

  it('refuses a file outside appendPaths, a second write of one path, a throw and a broken stack', async () => {
    const outside = loaded('genara/out', { apply: () => undefined, transition: (ctx) => ctx.workspace.write('src/x.ts', '') });
    expect((await transitionStack(input([outside]))).errors).toEqual(['genara/out: transition failed — src/x.ts is outside its appendPaths']);
    const twice = loaded('genara/twice', {
      apply: () => undefined,
      transition: async (ctx) => {
        await ctx.workspace.write('migrations/a.sql', '');
        await ctx.workspace.write('migrations/a.sql', '');
      },
    });
    expect((await transitionStack(input([twice]))).errors[0]).toContain('already created in this transition');
    const thrower = loaded('genara/throw', { apply: () => undefined, transition: () => { throw 'nope'; } }, { appendPaths: undefined });
    expect((await transitionStack(input([thrower]))).errors).toEqual(['genara/throw: transition failed — nope']);
    const orphan = loaded('genara/orphan', { apply: () => undefined }, { dependencies: { 'genara/gone': '^1.0.0' } });
    expect((await transitionStack(input([orphan]))).errors.length).toBeGreaterThan(0);
  });
});

describe('render and appendPaths', () => {
  it('a render may not write where only a transition creates', async () => {
    const sneaky = loaded('genara/sneaky', { apply: (ctx) => ctx.workspace.write('migrations/x.sql', '') });
    const result = await applyStack({ plugins: [sneaky], spec: stubSpec(), specData: now, services: [] });
    expect(result.errors).toEqual(['genara/sneaky: render touched migrations/x.sql, which only transition may create']);
  });
});

describe('transitionProject', () => {
  const pinned = (version: string) =>
    ({ ...now, plugins: [{ id: 'genara/migrations', version, enabled: true, serviceIds: [] }] }) as unknown as ProjectSpecification;

  it('runs the stack the new spec pins over its generatable services', async () => {
    const result = await transitionProject({ before: null, specData: pinned('1.0.0'), plugins: [migrations] });
    expect([result.errors, result.files.map((file) => file.path), result.serviceIds]).toEqual([[], ['migrations/init.sql'], []]);
    const narrowed = await transitionProject({ before: null, specData: pinned('1.0.0'), plugins: [migrations], serviceIds: ['a'] });
    expect(narrowed.serviceIds).toEqual([]);
  });

  it('narrows a service plugin to the requested services', async () => {
    const svc = loaded(
      'genara/svc',
      { apply: () => undefined, transition: (ctx) => ctx.workspace.write(`migrations/${ctx.serviceId}.sql`, 'x') },
      { target: 'service' },
    );
    const specData = { ...now, plugins: [{ id: 'genara/svc', version: '1.0.0', enabled: true, serviceIds: [] }] } as unknown as ProjectSpecification;
    const result = await transitionProject({ before: now, specData, plugins: [svc], serviceIds: ['b'] });
    expect([result.serviceIds, result.files.map((file) => file.path)]).toEqual([['b'], ['migrations/b.sql']]);
  });

  it('names a missing pin and writes nothing', async () => {
    const result = await transitionProject({ before: null, specData: pinned('2.0.0'), plugins: [migrations] });
    expect([result.errors, result.files]).toEqual([['genara/migrations: pinned 2.0.0, found 1.0.0'], []]);
  });
});

describe('syncChangeSet', () => {
  it('is the render diff plus creates for the appended files, in op order', () => {
    const before = new Map([['a.txt', 'old\n'], ['gone.txt', 'x\n']]);
    const after = new Map([['a.txt', 'new\n']]);
    const { ops } = syncChangeSet(before, after, new Map([['migrations/2.sql', 'y']]));
    expect(ops.map((op) => op.op)).toEqual(['delete', 'edit', 'create']);
    expect(ops[2]).toEqual({ op: 'create', path: 'migrations/2.sql', content: 'y' });
  });
});
