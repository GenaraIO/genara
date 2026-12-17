import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { loadPluginFromBundle, type ProgramBundle } from '@genara-io/engine/runtime';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { ENV_FILE, README_FILE, TOOLS_FILE, escapeDollars } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';
import valkeyManifestJson from 'io.genara.valkey/plugin.json';
import valkeyModule from 'io.genara.valkey/src/apply';
import pgvectorManifestJson from 'io.genara.pgvector/plugin.json';
import pgvectorModule from 'io.genara.pgvector/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

type ProjectSpecification = PluginContext['specData'];
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

const stack = (specData: ProjectSpecification): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(helmManifestJson), module: helmModule },
    // The tool plugins themselves: their installations in the spec need them in the run, and they need the helm chart.
    { manifest: load(valkeyManifestJson), module: valkeyModule },
    { manifest: load(pgvectorManifestJson), module: pgvectorModule },
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

/** The mini spec with a Valkey tool and a pgvector tool, each plugin installed on its own tool. */
const withTools = (options: { valkey?: Record<string, unknown>; pgvector?: Record<string, unknown>; installed?: boolean } = {}): ProjectSpecification => {
  const specData = structuredClone(MINI_SPEC) as unknown as Record<string, unknown>;
  specData.externalTools = {
    't-cache': { ...stamps, id: 't-cache', name: 'cache', description: 'Cache' },
    't-vectors': { ...stamps, id: 't-vectors', name: 'search-index', description: 'Embeddings' },
  };
  specData.plugins =
    options.installed === false
      ? []
      : [
          { id: 'genara/valkey', version: '0.1.0', enabled: true, configuration: { options: options.valkey ?? {} }, serviceIds: [], toolIds: ['t-cache'] },
          { id: 'genara/pgvector', version: '0.1.0', enabled: true, configuration: { options: options.pgvector ?? {} }, serviceIds: [], toolIds: ['t-vectors'] },
        ];
  return specData as unknown as ProjectSpecification;
};

const dockerAvailable = (): boolean => Bun.spawnSync(['docker', 'compose', 'version'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

describe('genara/docker-compose tools', () => {
  it('writes nothing when no tool has Valkey or pgvector installed', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTools({ installed: false })));
    expect(result.errors).toEqual([]);
    expect(store.read(TOOLS_FILE)).toBeNull();
  });

  it('writes a Valkey service with the unprivileged user, a read-only root, a health check and a volume', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTools()));
    const file = store.read(TOOLS_FILE)!;
    const valkey = file.slice(file.indexOf('  cache:'), file.indexOf('  search-index:'));
    expect(valkey).toContain('image: valkey/valkey:9.1.4-alpine@sha256:56729e68bdda139cbd3f6a2538683dc3523325fc5711ea1a379938f1b37893f0');
    expect(valkey).toContain('user: "999:1000"');
    expect(valkey).toContain('command: ["sh", "-c", "sh /acl.sh && exec valkey-server --aclfile /acl/users.acl --appendonly yes --save \\"\\""]');
    expect(valkey).toContain('tmpfs: ["/tmp", "/acl"]');
    expect(valkey).toContain('read_only: true');
    expect(valkey).toContain('cap_drop: ["ALL"]');
    expect(valkey).toContain('test: ["CMD", "valkey-cli", "--user", "probe", "--pass", "probe", "--no-auth-warning", "ping"]');
    expect(valkey).toContain('- cache-data:/data');
  });

  it('writes a pgvector service whose first start runs the init script, and asks for its password in .env', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTools({ pgvector: { dimension: 768, metric: 'l2', index: 'ivfflat', ivfLists: 50 } })));
    const file = store.read(TOOLS_FILE)!;
    const vectors = file.slice(file.indexOf('  search-index:'));
    expect(vectors).toContain('image: pgvector/pgvector:0.8.7-pg18');
    expect(vectors).toContain('POSTGRES_PASSWORD: ${SEARCH_INDEX_PASSWORD:?set SEARCH_INDEX_PASSWORD in .env}');
    expect(vectors).toContain('target: /docker-entrypoint-initdb.d/10-pgvector.sql');
    expect(vectors).toContain('- search-index-data:/var/lib/postgresql');
    expect(file).toContain('  search-index-init:\n    content: |\n      CREATE EXTENSION IF NOT EXISTS vector;');
    expect(file).toContain('embedding vector(768) NOT NULL');
    expect(file).toContain('USING ivfflat (embedding vector_l2_ops) WITH (lists = 50)');
    expect(file).toContain('volumes:\n  cache-data:\n  search-index-data:');
    expect(store.read(ENV_FILE)).toBe('SEARCH_INDEX_PASSWORD=\n');
  });

  it('reads the options of each tool plugin from its own installation', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTools({ valkey: { image: 'valkey/valkey:9.0.8-alpine', persistence: false }, pgvector: { image: 'pgvector/pgvector:0.8.7-pg17' } })));
    const file = store.read(TOOLS_FILE)!;
    expect(file).toContain('image: valkey/valkey:9.0.8-alpine\n');
    expect(file).toContain('--appendonly no --save');
    expect(file).toContain('image: pgvector/pgvector:0.8.7-pg17\n');
  });

  it('tells how to reach each tool from the other services', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTools()));
    const readme = store.read(README_FILE)!;
    expect(readme).toContain('`redis://cache:6379`');
    expect(readme).toContain('postgresql://postgres:${SEARCH_INDEX_PASSWORD}@search-index:5432/postgres');
  });

  it('gives a Valkey user with a password variable to each service an arrow reaches the tool from', async () => {
    const specData = withTools() as unknown as { workflows?: Record<string, unknown> };
    const at = { x: 0, y: 0 };
    specData.workflows = {
      'wf-cache': {
        ...stamps,
        id: 'wf-cache',
        name: 'Cache',
        elements: { caller: { type: 'endpoint', endpointId: 'e-1', position: at }, tool: { type: 'externalTool', toolId: 't-cache', position: at } },
        connectors: { c1: { originId: 'caller', destinationId: 'tool' } },
      },
    };
    const store = new MemoryStore();
    expect((await runStack(store, stack(specData as unknown as ProjectSpecification))).errors).toEqual([]);
    const file = store.read(TOOLS_FILE)!;
    expect(file).toContain('ACL_BILLING_API_PASSWORD: ${CACHE_BILLING_API_PASSWORD:?set CACHE_BILLING_API_PASSWORD in .env}');
    expect(file).toContain('user billing-api on #$$(printf %s "$$ACL_BILLING_API_PASSWORD" | sha256sum');
    expect(store.read(ENV_FILE)).toContain('CACHE_BILLING_API_PASSWORD=\n');
    expect(store.read(README_FILE)).toContain('`CACHE_BILLING_API_PASSWORD`');
  });

  it('writes only the services of the plugins that are installed', async () => {
    const specData = withTools() as unknown as { plugins: { id: string }[] };
    specData.plugins = specData.plugins.filter((entry) => entry.id === 'genara/valkey');
    const store = new MemoryStore();
    await runStack(store, stack(specData as unknown as ProjectSpecification));
    const file = store.read(TOOLS_FILE)!;
    expect(file).toContain('  cache:');
    expect(file).not.toContain('search-index');
    expect(file).not.toContain('-init:');
    expect(store.read(ENV_FILE)).toBe('');
  });

  it('renders the same files from the built bundle as from the source', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'docker-compose-tools-run-'));
    try {
      const build = await Bun.build({ entrypoints: [join(import.meta.dir, '../src/apply.ts')], target: 'node', external: ['@knochengesichters1/*', '@genara-io/*', 'typescript'], outdir: dir, naming: 'plugin.js' });
      expect(build.success).toBe(true);
      const bundle: ProgramBundle = { formatVersion: 4, entry: 'dist/plugin.js', files: { 'dist/plugin.js': readFileSync(join(dir, 'plugin.js')).toString('base64') } };
      const loaded = await loadPluginFromBundle(load(manifestJson), bundle, { runRoot: join(dir, 'run'), nodeModules: join(import.meta.dir, '../../../node_modules') });
      const fromSource = new MemoryStore();
      await runStack(fromSource, stack(withTools()));
      const input = stack(withTools());
      const fromBundle = new MemoryStore();
      await runStack(fromBundle, { ...input, plugins: input.plugins.map((plugin) => (plugin.manifest.id === 'genara/docker-compose' ? { ...plugin, module: loaded.module } : plugin)) });
      expect(fromBundle.read(TOOLS_FILE)).toContain('valkey-server');
      expect(Object.fromEntries(fromBundle.list().map((path) => [path, fromBundle.read(path)]))).toEqual(Object.fromEntries(fromSource.list().map((path) => [path, fromSource.read(path)])));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('carries no code of the two tool plugins in its bundle', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'docker-compose-tools-bundle-'));
    try {
      const build = await Bun.build({ entrypoints: [join(import.meta.dir, '../src/apply.ts')], target: 'node', external: ['@knochengesichters1/*', '@genara-io/*', 'typescript'], outdir: dir, naming: 'plugin.js' });
      expect(build.success).toBe(true);
      const code = readFileSync(join(dir, 'plugin.js'), 'utf8');
      // Their own symbols: the option checks, the init script writer and the Valkey user constant.
      for (const symbol of ['settingsOf', 'CREATE EXTENSION', 'var RUN_AS = ']) expect(code).not.toContain(symbol);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('doubles a dollar sign, which compose would otherwise interpolate', () => {
    expect(escapeDollars("select '$1' as a$b")).toBe("select '$$1' as a$$b");
  });

  it('is accepted by docker compose when it is available', async () => {
    if (!dockerAvailable()) return;
    const store = new MemoryStore();
    await runStack(store, stack(withTools()));
    const root = mkdtempSync(join(tmpdir(), 'docker-compose-tools-'));
    try {
      writeFileSync(join(root, 'docker-compose.tools.yaml'), store.read(TOOLS_FILE)!);
      const result = Bun.spawnSync(['docker', 'compose', '-f', join(root, 'docker-compose.tools.yaml'), 'config', '-q'], { env: { ...process.env, SEARCH_INDEX_PASSWORD: 'x' }, stderr: 'pipe', stdout: 'pipe' });
      expect(result.stderr.toString()).toBe('');
      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
