import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { CHART_ROOT, DEFAULT_IMAGE, DEFAULT_MEMORY, DEFAULT_STORAGE, RUN_AS, TOOLS_TEMPLATE, settingsOf } from '../src/apply';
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
  specData.externalTools = { 't-kv': { ...stamps, id: 't-kv', name: 'cache', description: 'Key-value store' } };
  specData.plugins = [
    { id: manifest.id, version: manifest.version, enabled: true, configuration: { options: configuration }, serviceIds: [], ...(chosen ? { toolIds: ['t-kv'] } : {}) },
  ];
  if (arrows) {
    specData.workflows = {
      'wf-kv': {
        ...stamps,
        id: 'wf-kv',
        name: 'Cache',
        elements: {
          world: { type: 'actor', name: 'World', position: at },
          resp: { type: 'externalTool', toolId: 't-kv', endpointKey: 'resp', position: at },
          whole: { type: 'externalTool', toolId: 't-kv', position: at },
          caller: { type: 'endpoint', endpointId: 'e-1', position: at },
        },
        connectors: {
          c1: { originId: 'world', destinationId: 'resp' },
          c2: { originId: 'caller', destinationId: 'whole' },
        },
      },
    };
  }
  return specData as unknown as ProjectSpecification;
};

const helmAvailable = (): boolean => Bun.spawnSync(['helm', 'version', '--short'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

function helm(store: MemoryStore): { code: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'valkey-plugin-'));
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

describe('genara/valkey', () => {
  it('renders nothing when the plugin is installed on no tool', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(true, {}, false)));
    expect(result.errors).toEqual([]);
    expect(store.read(TOOLS_TEMPLATE)).toBeNull();
  });

  it('renders the Service and the StatefulSet with the pinned image and a volume, and no policy without arrows', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(false)));
    expect(result.errors).toEqual([]);

    const rendered = helm(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('kind: StatefulSet');
    expect(rendered.out).toContain(`image: ${DEFAULT_IMAGE}`);
    expect(rendered.out).toContain(`storage: ${DEFAULT_STORAGE}`);
    expect(rendered.out).toContain(`requests: { cpu: 100m, memory: ${DEFAULT_MEMORY} }`);
    expect(rendered.out).toContain(`limits: { memory: ${DEFAULT_MEMORY} }`);
    expect(rendered.out).toContain('serviceAccountName: cache');
    expect(rendered.out).toContain('- { name: resp, port: 6379, targetPort: resp, protocol: TCP }');
    expect(rendered.out).toContain('command: ["valkey-server", "--aclfile", "/acl/users.acl", "--appendonly", "yes", "--save", ""]');
    expect(rendered.out).not.toContain('name: cache-arrows');
  }, 30_000);

  it('lets the actor and the service reach port 6379, and nothing else, and calls nothing itself', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(true)));
    expect(result.errors).toEqual([]);

    const policy = store.read(TOOLS_TEMPLATE)!.split('name: cache-arrows')[1]!;
    expect(policy).toContain('- fromEntities:\n        - ingress\n        - world');
    expect(policy).toContain('app: billing-api');
    expect(policy).toContain('- { port: "6379", protocol: TCP }');
    expect(policy).not.toContain('egress:');

    const rendered = helm(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('name: cache-arrows');
  }, 30_000);

  it('gives each client service its own user, switches default off and holds no plain password', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool(true)));
    expect(result.errors).toEqual([]);
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain('- name: ACL_BILLING_API_PASSWORD');
    expect(yaml).toContain('name: cache-billing-api-credentials');
    expect(yaml).toContain("echo 'user default off'");
    expect(yaml).toContain('user probe on nopass resetkeys -@all +ping');
    expect(yaml).toContain('user billing-api on #$(printf %s \\"$ACL_BILLING_API_PASSWORD\\" | sha256sum');
    expect(yaml).toContain('"--user", "probe"');
    expect(yaml).toContain('- { name: acl, mountPath: /acl, readOnly: true }');
    expect(yaml).toContain('emptyDir: { medium: Memory }');
    expect(yaml).not.toMatch(/password: ['"`]/);
  });

  it('leaves the ACL script as a plain file for the tools that run beside it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(true)));
    const script = store.read('deployment-config/tools/cache.valkey.acl.sh')!;
    expect(script).toContain("echo 'user default off'");
    expect(script).toContain('user billing-api on #$(printf %s "$ACL_BILLING_API_PASSWORD" | sha256sum');
    expect(script.endsWith('\n')).toBe(true);
    const none = new MemoryStore();
    await runStack(none, stack(withTool(false)));
    expect(none.read('deployment-config/tools/cache.valkey.acl.sh')).not.toContain('ACL_');
  });

  it('asks the Reloader to restart the pod when a credentials Secret changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(true)));
    expect(store.read(TOOLS_TEMPLATE)!).toContain('kind: StatefulSet\nmetadata:\n  name: cache\n  namespace: {{ .Values.namespace }}\n  annotations:\n    # A changed credentials Secret restarts the pod, which rebuilds the ACL file from it.\n    reloader.stakater.com/auto: "true"');
  });

  it('writes no client user for a tool nobody points at, only default off and the probe', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false)));
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain("echo 'user default off'");
    expect(yaml).not.toContain('ACL_');
    expect(yaml).not.toContain('-credentials');
  });

  it('runs unprivileged with a read-only root, every capability dropped and the volume as the only writable path', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false)));
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain(`runAsUser: ${RUN_AS.user}\n        runAsGroup: ${RUN_AS.group}\n        fsGroup: ${RUN_AS.group}`);
    expect(yaml).toContain('runAsNonRoot: true');
    expect(yaml).toContain('allowPrivilegeEscalation: false\n            readOnlyRootFilesystem: true');
    expect(yaml).toContain('drop: [ALL]');
    expect(yaml).toContain('type: RuntimeDefault');
    expect(yaml).toContain('- { name: data, mountPath: /data }');
    expect(yaml).not.toContain('privileged');
  });

  it('takes the image, the storage, the memory and the persistence from the options', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false, { image: 'valkey/valkey:9.0.8-alpine', storage: '20Gi', memory: '2Gi', persistence: false })));
    const yaml = store.read(TOOLS_TEMPLATE)!;
    expect(yaml).toContain('image: valkey/valkey:9.0.8-alpine\n');
    expect(yaml).toContain('storage: 20Gi');
    expect(yaml).toContain('limits: { memory: 2Gi }');
    expect(yaml).toContain('command: ["valkey-server", "--aclfile", "/acl/users.acl", "--appendonly", "no", "--save", ""]');
  });

  it('appends its section to the checklist once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool(false)));
    expect(store.read(`${CHART_ROOT}/GENESIS-CHECKLISTE.md`)!.split('## Valkey (genara/valkey)').length).toBe(2);
  });

  it('refuses an endpoint key Valkey does not have', async () => {
    const specData = withTool(true) as unknown as { workflows: Record<string, { elements: Record<string, Record<string, unknown>> }> };
    specData.workflows['wf-kv']!.elements.resp!.endpointKey = 'grpc';
    const result = await runStack(new MemoryStore(), stack(specData as unknown as ProjectSpecification));
    expect(result.errors.join('\n')).toContain('no endpoint "grpc"');
  });

  it('refuses an image without a fixed tag and a malformed quantity, and takes a digest', () => {
    expect(settingsOf({})).toEqual({ image: DEFAULT_IMAGE, storage: DEFAULT_STORAGE, memory: DEFAULT_MEMORY, persistence: true });
    expect(() => settingsOf({ image: 'valkey/valkey' })).toThrow('fixed tag');
    expect(() => settingsOf({ image: 'Valkey/valkey:9' })).toThrow('fixed tag');
    expect(() => settingsOf({ image: 'valkey/valkey:9@sha256:abc' })).toThrow('fixed tag');
    expect(() => settingsOf({ storage: '5' })).toThrow('quantity');
    expect(() => settingsOf({ memory: '256MB' })).toThrow('memory');
    expect(settingsOf({ image: 'valkey/valkey:9.1.4-alpine' }).image).toBe('valkey/valkey:9.1.4-alpine');
  });
});
