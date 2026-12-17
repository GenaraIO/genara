import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { loadPluginFromBundle, type ProgramBundle } from '@genara-io/engine/runtime';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { writeClients } from '../src/client';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

type ProjectSpecification = PluginContext['specData'];
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const at = { x: 0, y: 0 };

const stack = (specData: ProjectSpecification): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(helmManifestJson), module: helmModule },
    { manifest: load(manifestJson), module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

/** The mini spec with a pgvector tool, and optionally the arrow from the endpoint of billing-api to it. */
const withTool = (options: { arrow?: boolean; second?: boolean; endpointKey?: string; pgvector?: Record<string, unknown> } = {}): ProjectSpecification => {
  const { arrow = true, second = false, endpointKey } = options;
  const specData = structuredClone(MINI_SPEC) as unknown as Record<string, unknown>;
  specData.externalTools = {
    't-vec': { ...stamps, id: 't-vec', name: 'search-index', description: 'Embeddings' },
    ...(second ? { 't-two': { ...stamps, id: 't-two', name: 'faq', description: 'FAQ' } } : {}),
  };
  specData.plugins = [
    { id: 'genara/pgvector', version: '0.1.0', enabled: true, configuration: { options: options.pgvector ?? { dimension: 768, metric: 'l2' } }, serviceIds: [], toolIds: second ? ['t-vec', 't-two'] : ['t-vec'] },
  ];
  if (arrow) {
    specData.workflows = {
      'wf-vec': {
        ...stamps,
        id: 'wf-vec',
        name: 'Search',
        elements: {
          caller: { type: 'endpoint', endpointId: 'e-1', position: at },
          tool: { type: 'externalTool', toolId: 't-vec', ...(endpointKey ? { endpointKey } : {}), position: at },
          ...(second ? { other: { type: 'externalTool', toolId: 't-two', position: at } } : {}),
        },
        connectors: { c1: { originId: 'caller', destinationId: 'tool' }, ...(second ? { c2: { originId: 'caller', destinationId: 'other' } } : {}) },
      },
    };
  }
  return specData as unknown as ProjectSpecification;
};

const SERVICE = 'services/billing-api';
const CLIENT = `${SERVICE}/src/search-index.pgvector.service.ts`;

describe('genara/pgvector clients for NestJS', () => {
  it('writes nothing for a service without an arrow to a pgvector tool', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool({ arrow: false })));
    expect(result.errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('.pgvector.service.ts'))).toBe(false);
  });

  it('writes a client with the operator of the metric, the dimension of the tool and no password in the code', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack(withTool()))).errors).toEqual([]);
    const client = store.read(CLIENT)!;
    expect(client).toContain('export class SearchIndexVectorService implements OnModuleDestroy');
    expect(client).toContain('const DIMENSION = 768;');
    expect(client).toContain('embedding <-> $1::vector AS distance');
    expect(client).toContain("process.env.SEARCH_INDEX_URL ?? 'postgresql://postgres@search-index:5432/postgres'");
    expect(client).toContain('if (process.env.SEARCH_INDEX_PASSWORD) url.password = process.env.SEARCH_INDEX_PASSWORD;');
    expect(client).toContain('connectionString: SearchIndexVectorService.buildConnectionString()');
    expect(client).not.toMatch(/new Pool\(\{[^}]*password:/);
    expect(client).toContain('payload @> $3::jsonb');
    expect(client).toContain('Number.isFinite(value)');
    expect(client).toContain('async remove(id: string)');
    expect(client).not.toMatch(/password: ['"`]/);
  });

  it('takes the operator and the vector type from the tool options', async () => {
    const operators: Record<string, string> = { cosine: '<=>', l2: '<->', ip: '<#>', l1: '<+>' };
    for (const [metric, operator] of Object.entries(operators)) {
      const store = new MemoryStore();
      await runStack(store, stack(withTool({ pgvector: { dimension: 1024, metric, vectorType: 'halfvec' } })));
      const client = store.read(CLIENT)!;
      expect(client).toContain(`embedding ${operator} $1::halfvec AS distance`);
      expect(client).toContain('$2::halfvec');
      expect(client).toContain('const DIMENSION = 1024;');
    }
  });

  it('registers the client in the app module, adds pg and documents both variables', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool({ endpointKey: 'sql' })));
    const appModule = store.read(`${SERVICE}/src/app.module.ts`)!;
    expect(appModule).toContain("import { SearchIndexVectorService } from './search-index.pgvector.service';");
    expect(appModule).toContain('SearchIndexVectorService');
    const pkg = JSON.parse(store.read(`${SERVICE}/package.json`)!);
    expect(pkg.dependencies.pg).toBe('^8.23.1');
    expect(pkg.devDependencies['@types/pg']).toBe('^8.23.1');
    const env = store.read(`${SERVICE}/.env-example`)!;
    expect(env).toContain('SEARCH_INDEX_URL=postgresql://postgres@search-index:5432/postgres\n');
    expect(env).toContain('SEARCH_INDEX_PASSWORD=\n');
  });

  it('writes one client per tool and writes the env block once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool({ second: true })));
    expect(store.read(`${SERVICE}/src/faq.pgvector.service.ts`)).toContain('class FaqVectorService');
    expect(store.read(CLIENT)).not.toBeNull();
    await runStack(store, stack(withTool({ second: true })));
    expect(store.read(`${SERVICE}/.env-example`)!.match(/FAQ_URL=/g)).toHaveLength(1);
  });

  it('is deterministic and idempotent over its own output', async () => {
    await assertDeterministic(stack(withTool()));
    const store = new MemoryStore();
    await runStack(store, stack(withTool()));
    const before = Object.fromEntries(store.list().map((path) => [path, store.read(path)]));
    expect((await runStack(store, stack(withTool()))).errors).toEqual([]);
    expect(Object.fromEntries(store.list().map((path) => [path, store.read(path)]))).toEqual(before);
  });

  it('fails clearly without a service id and without the module it registers into', async () => {
    const workspace = { read: async () => null, write: async () => undefined, mergeJson: async () => undefined };
    await expect(writeClients({ specData: withTool(), workspace, plugins: { all: () => [], has: () => false, get: () => undefined }, config: { options: { dimension: 768, vectorType: 'vector', metric: 'l2' } }, log: () => undefined } as never)).rejects.toThrow('left no services/billing-api/src/app.module.ts');
  });

  it('writes no client without genara/nestjs in the stack', async () => {
    const store = new MemoryStore();
    const input = stack(withTool());
    input.plugins = input.plugins.filter((plugin) => plugin.manifest.id !== 'genara/nestjs');
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('.pgvector.service.ts'))).toBe(false);
  });

  it('renders the same files from the built bundle as from the source', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pgvector-client-run-'));
    try {
      const build = await Bun.build({ entrypoints: [join(import.meta.dir, '../src/apply.ts')], target: 'node', external: ['@knochengesichters1/*', '@genara-io/*', 'typescript'], outdir: dir, naming: 'plugin.js' });
      expect(build.success).toBe(true);
      const bundle: ProgramBundle = { formatVersion: 4, entry: 'dist/plugin.js', files: { 'dist/plugin.js': readFileSync(join(dir, 'plugin.js')).toString('base64') } };
      const loaded = await loadPluginFromBundle(load(manifestJson), bundle, { runRoot: join(dir, 'run'), nodeModules: join(import.meta.dir, '../../../node_modules') });
      const fromSource = new MemoryStore();
      await runStack(fromSource, stack(withTool()));
      const input = stack(withTool());
      const fromBundle = new MemoryStore();
      await runStack(fromBundle, { ...input, plugins: input.plugins.map((plugin) => (plugin.manifest.id === 'genara/pgvector' ? { ...plugin, module: loaded.module } : plugin)) });
      expect(fromBundle.read(CLIENT)).toContain('const DIMENSION = 768;');
      expect(Object.fromEntries(fromBundle.list().map((path) => [path, fromBundle.read(path)]))).toEqual(Object.fromEntries(fromSource.list().map((path) => [path, fromSource.read(path)])));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
