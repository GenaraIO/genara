import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { CHART_ROOT, DEFAULT_IMAGE, DEFAULT_MEMORY, DEFAULT_STORAGE, TOOLS_TEMPLATE, initSql, operatorClassOf, settingsOf } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
type ProjectSpecification = PluginContext['specData'];
const at = { x: 0, y: 0 };
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

const stack = (specData: ProjectSpecification): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(helmManifestJson), module: helmModule },
    { manifest, module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

/** The mini spec with one tool, the plugin installed on it, and the arrows a project would draw around it. */
const withTool = (arrows: boolean, configuration: Record<string, unknown> = {}, chosen = true): ProjectSpecification => {
  const specData = structuredClone(MINI_SPEC) as unknown as Record<string, unknown>;
  specData.externalTools = { 't-vec': { ...stamps, id: 't-vec', name: 'vectors', description: 'Vector store' } };
  specData.plugins = [
    { id: manifest.id, version: manifest.version, enabled: true, configuration: { options: configuration }, serviceIds: [], ...(chosen ? { toolIds: ['t-vec'] } : {}) },
  ];
  if (arrows) {
    specData.workflows = {
      'wf-vec': {
        ...stamps,
        id: 'wf-vec',
        name: 'Search',
        elements: {
          world: { type: 'actor', name: 'World', position: at },
          api: { type: 'endpoint', endpointId: 'e-1', position: at },
          sql: { type: 'externalTool', toolId: 't-vec', endpointKey: 'sql', position: at },
          whole: { type: 'externalTool', toolId: 't-vec', position: at },
          hook: { type: 'endpoint', endpointId: 'e-2', position: at },
        },
        connectors: {
          c1: { originId: 'api', destinationId: 'sql' },
          c2: { originId: 'whole', destinationId: 'hook' },
          c3: { originId: 'world', destinationId: 'sql' },
          c4: { originId: 'whole', destinationId: 'api' },
        },
      },
    };
  }
  return specData as unknown as ProjectSpecification;
};

const helmAvailable = (): boolean => Bun.spawnSync(['helm', 'version', '--short'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

function helm(store: MemoryStore): { code: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'pgvector-plugin-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${CHART_ROOT}/`)) continue;
      const target = join(root, path.slice(CHART_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const args = ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'];
    const result = Bun.spawnSync(['helm', ...args, root], { stderr: 'pipe', stdout: 'pipe' });
    return { code: result.exitCode, out: `${result.stdout.toString()}\n${result.stderr.toString()}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/pgvector', () => {
  it('renders nothing when the plugin is installed on no tool', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(true, {}, false)));
    expect(result.errors).toEqual([]);
    expect(store.read(TOOLS_TEMPLATE)).toBeNull();
  });

  it('renders the init script, the Service and a StatefulSet with the pinned image, a volume and no password in the chart', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(false)));
    expect(result.errors).toEqual([]);

    const rendered = helm(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('kind: StatefulSet');
    expect(rendered.out).toContain(`image: ${DEFAULT_IMAGE}`);
    expect(rendered.out).toContain(`storage: ${DEFAULT_STORAGE}`);
    expect(rendered.out).toContain(`limits: { memory: ${DEFAULT_MEMORY} }`);
    expect(rendered.out).toContain('serviceAccountName: vectors');
    expect(rendered.out).toContain('- { name: sql, port: 5432, targetPort: sql, protocol: TCP }');
    expect(rendered.out).toContain('name: vectors-init');
    expect(rendered.out).toContain('CREATE EXTENSION IF NOT EXISTS vector;');
    expect(rendered.out).toContain('embedding vector(1536) NOT NULL');
    expect(rendered.out).toContain('USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)');
    expect(rendered.out).toContain('name: vectors-credentials');
    expect(rendered.out).toContain('secretKeyRef:');
    expect(rendered.out).not.toContain('name: vectors-arrows');
  }, 30_000);

  it('lets the service reach the named port and the tool call the service, and nothing else', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(true)));
    expect(result.errors).toEqual([]);

    const policy = store.read(TOOLS_TEMPLATE)!.split('name: vectors-arrows')[1]!;
    expect(policy).toContain('- fromEntities:\n        - ingress\n        - world');
    expect(policy).toContain('app: billing-api');
    expect(policy).toContain('- { port: "5432", protocol: TCP }');
    expect(policy).toContain('egress:');
    expect(policy).toContain('- { port: "3000", protocol: TCP }');

    const rendered = helm(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('name: vectors-arrows');
  }, 30_000);

  it('runs as a non-root user with every capability dropped, without privilege escalation', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false)));
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain('runAsNonRoot: true\n        runAsUser: 999');
    expect(yaml).toContain('allowPrivilegeEscalation: false\n            capabilities:\n              drop: [ALL]');
    expect(yaml).toContain('type: RuntimeDefault');
    expect(yaml).not.toContain('privileged');
  });

  it('takes image, storage, memory and the vector settings from the options', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false, { image: 'pgvector/pgvector:0.8.7-pg17', storage: '200Gi', memory: '8Gi', dimension: 768, vectorType: 'halfvec', metric: 'l2', index: 'ivfflat', ivfLists: 300 })));
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain('image: pgvector/pgvector:0.8.7-pg17');
    expect(yaml).toContain('storage: 200Gi');
    expect(yaml).toContain('limits: { memory: 8Gi }');
    expect(yaml).toContain('embedding halfvec(768) NOT NULL');
    expect(yaml).toContain('USING ivfflat (embedding halfvec_l2_ops) WITH (lists = 300)');
    expect(yaml).not.toContain('USING hnsw');
  });

  it('leaves the init script as a plain file for the tools that run beside it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false, { dimension: 768, vectorType: 'halfvec', metric: 'l2' })));
    const files = store.list().filter((path) => path.startsWith('deployment-config/tools/') && path.endsWith('.pgvector.sql'));
    expect(files).toHaveLength(1);
    const sql = store.read(files[0]!)!;
    expect(sql).toContain('embedding halfvec(768) NOT NULL');
    expect(sql).toContain('halfvec_l2_ops');
    expect(sql.endsWith('\n')).toBe(true);
  });

  it('appends its section to the checklist once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false)));
    await runStack(store, stack(withTool(false)));
    expect(store.read(`${CHART_ROOT}/GENESIS-CHECKLISTE.md`)!.split('## pgvector (genara/pgvector)').length).toBe(2);
  });

  it('refuses an endpoint key pgvector does not have', async () => {
    const specData = withTool(true) as unknown as { workflows: Record<string, { elements: Record<string, Record<string, unknown>> }> };
    specData.workflows['wf-vec']!.elements.sql!.endpointKey = 'grpc';
    const result = await runStack(new MemoryStore(), stack(specData as unknown as ProjectSpecification));
    expect(result.errors.join('\n')).toContain('no endpoint "grpc"');
  });

  it('writes the index of the chosen metric and type, and none for index none', () => {
    const base = settingsOf({});
    expect(operatorClassOf('vector', 'ip')).toBe('vector_ip_ops');
    expect(operatorClassOf('halfvec', 'l1')).toBe('halfvec_l1_ops');
    expect(initSql({ ...base, index: 'none' })).not.toContain('CREATE INDEX');
    expect(initSql({ ...base, metric: 'ip', hnswM: 24, hnswEfConstruction: 100 })).toContain('USING hnsw (embedding vector_ip_ops) WITH (m = 24, ef_construction = 100)');
  });

  it('refuses a bad image, quantity, choice or a dimension the index cannot hold', () => {
    expect(settingsOf({})).toEqual({ image: DEFAULT_IMAGE, storage: DEFAULT_STORAGE, memory: DEFAULT_MEMORY, dimension: 1536, vectorType: 'vector', metric: 'cosine', index: 'hnsw', hnswM: 16, hnswEfConstruction: 64, ivfLists: 100 });
    expect(() => settingsOf({ image: 'pgvector/pgvector' })).toThrow('fixed tag');
    expect(() => settingsOf({ storage: '10' })).toThrow('quantity');
    expect(() => settingsOf({ memory: '1GB' })).toThrow('memory');
    expect(() => settingsOf({ index: 'ivfflat', metric: 'l1' })).toThrow('no L1 operator class');
    expect(() => settingsOf({ metric: 'hamming' })).toThrow('one of cosine, l2, ip, l1');
    expect(() => settingsOf({ dimension: 0 })).toThrow('whole number');
    expect(() => settingsOf({ dimension: 1.5 })).toThrow('whole number');
    expect(() => settingsOf({ dimension: 3072 })).toThrow('vector can index at most 2000 dimensions');
    expect(() => settingsOf({ dimension: 4001, vectorType: 'halfvec' })).toThrow('halfvec can index at most 4000');
    expect(settingsOf({ dimension: 3072, vectorType: 'halfvec' }).dimension).toBe(3072);
    expect(settingsOf({ dimension: 3072, index: 'none' }).dimension).toBe(3072);
    expect(() => settingsOf({ hnswM: 32, hnswEfConstruction: 40 })).toThrow('at least twice hnswM (64)');
    expect(settingsOf({ index: 'ivfflat', hnswM: 32, hnswEfConstruction: 40 }).index).toBe('ivfflat');
  });
});
