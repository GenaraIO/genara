import { describe, expect, it } from 'bun:test';
import { pluginManifestV2Schema, type PluginManifestV2, type PluginModule } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { assertDeterministic, assertManifestInSync, diffSnapshots, runStack, stubSpec, withBucket, withDatabase } from '../src/index';
import { MINI_SPEC } from '../src/mini-spec';

const manifest = (id: string, partial: Partial<PluginManifestV2> = {}): PluginManifestV2 =>
  pluginManifestV2Schema.parse({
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
    ...partial,
  });

const plugin = (id: string, apply: PluginModule['apply']): LoadedPlugin => ({ manifest: manifest(id), module: { apply } });

const steady = plugin('genara/steady', async (ctx) => {
  await ctx.workspace.write('OVERVIEW.md', '# generated\n');
});
let counter = 0;
const flaky = plugin('genara/flaky', async (ctx) => {
  await ctx.workspace.write('OVERVIEW.md', `# run ${counter++}\n`);
});
const broken = plugin('genara/broken', async () => {
  throw new Error('boom');
});

describe('runStack', () => {
  it('runs a stack against a stub spec and records its files', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, { plugins: [steady], services: [] });
    expect(result.errors).toEqual([]);
    expect(store.snapshot()['OVERVIEW.md']).toBe('# generated\n');
  });

  it('passes a given spec through', async () => {
    const store = new MemoryStore();
    const spec = stubSpec();
    const result = await runStack(store, { plugins: [steady], services: [], spec, specData: {} });
    expect(result.errors).toEqual([]);
  });
});

describe('diffSnapshots', () => {
  it('names files only in one run and files that differ, sorted', () => {
    expect(diffSnapshots({ a: '1', b: '2', c: '3' }, { b: '2', c: '4', d: '5' })).toEqual([
      'a: only in first run',
      'c: content differs',
      'd: only in second run',
    ]);
  });
});

describe('assertDeterministic', () => {
  it('passes for a plugin that writes the same tree twice', async () => {
    await assertDeterministic({ plugins: [steady], services: [] });
  });

  it('fails for a plugin whose output changes between runs', async () => {
    await expect(assertDeterministic({ plugins: [flaky], services: [] })).rejects.toThrow('OVERVIEW.md: content differs');
  });

  it('fails with the plugin error when a run is not clean', async () => {
    await expect(assertDeterministic({ plugins: [broken], services: [] })).rejects.toThrow('assertDeterministic: first run failed');
  });
});

describe('withDatabase', () => {
  it('adds a database, a table and a connection from the first endpoint, drawn on a flow', () => {
    const spec = withDatabase(MINI_SPEC, 'svc-api', 'orders', 'read');
    expect(spec.databases?.['db-orders']).toEqual({ name: 'orders' });
    expect(Object.keys(spec.tables ?? {})).toContain('t-orders');
    const flow = spec.flows['f-orders-svc-api'];
    expect(spec.connections[flow!.edges.arrow!.connectionId]).toMatchObject({ from: { type: 'endpoint', id: 'e-1' }, to: { type: 'database', id: 'db-orders' }, access: 'read' });
  });

  it('seeds a MongoDB database with a collection', () => {
    const spec = withDatabase(MINI_SPEC, 'svc-api', 'feeds', 'readwrite', 'mongodb');
    expect(spec.databases?.['db-feeds']).toMatchObject({ engine: 'mongodb' });
    expect(Object.keys(spec.collections ?? {})).toContain('c-feeds');
  });

  it('refuses a service without an endpoint', () => {
    expect(() => withDatabase(MINI_SPEC, 'svc-none', 'orders')).toThrow('svc-none has no endpoint');
  });
});

describe('withBucket', () => {
  it('adds an external tool, installs the buckets plugin and connects the service to it', () => {
    const spec = withBucket(MINI_SPEC, 'svc-api', 'uploads');
    expect(spec.externalTools?.['t-uploads']).toEqual({ name: 'uploads' });
    expect(spec.plugins?.find((entry) => entry.toolIds?.includes('t-uploads'))).toBeDefined();
    expect(Object.values(spec.connections).map((connection) => connection.to)).toContainEqual({ type: 'externalTool', id: 't-uploads' });
  });

  it('extends an existing buckets installation and refuses a service without an endpoint', () => {
    const once = withBucket(MINI_SPEC, 'svc-api', 'uploads');
    const twice = withBucket(once, 'svc-api', 'exports');
    const installed = twice.plugins?.filter((entry) => entry.toolIds?.includes('t-uploads') && entry.toolIds?.includes('t-exports'));
    expect(installed).toHaveLength(1);
    expect(() => withBucket(MINI_SPEC, 'svc-none', 'uploads')).toThrow('svc-none has no endpoint');
  });
});

describe('assertManifestInSync', () => {
  it('is the SDK helper', () => {
    expect(typeof assertManifestInSync).toBe('function');
  });
});
