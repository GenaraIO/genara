import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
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
const at = { x: 0, y: 0 };
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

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

type Options = { endpointKey?: string | null; valkeyInstalled?: boolean; otherTool?: boolean; arrow?: boolean };

/** The mini spec with a cache tool (and optionally a second one), Valkey installed on it, and an arrow from billing-api. */
const withTool = ({ endpointKey = 'resp', valkeyInstalled = true, otherTool = false, arrow = true }: Options = {}): ProjectSpecification => {
  const specData = structuredClone(MINI_SPEC) as unknown as Record<string, unknown>;
  specData.externalTools = {
    't-cache': { ...stamps, id: 't-cache', name: 'cache', description: 'Cache' },
    ...(otherTool ? { 't-other': { ...stamps, id: 't-other', name: 'session-store', description: 'Sessions' } } : {}),
  };
  specData.plugins = [
    { id: 'genara/valkey', version: '0.1.0', enabled: true, configuration: { options: {} }, serviceIds: [], toolIds: valkeyInstalled ? ['t-cache', ...(otherTool ? ['t-other'] : [])] : [] },
  ];
  if (arrow) {
    specData.workflows = {
      'wf-kv': {
        ...stamps,
        id: 'wf-kv',
        name: 'Cache',
        elements: {
          caller: { type: 'endpoint', endpointId: 'e-1', position: at },
          cache: { type: 'externalTool', toolId: 't-cache', ...(endpointKey === null ? {} : { endpointKey }), position: at },
          ...(otherTool ? { other: { type: 'externalTool', toolId: 't-other', endpointKey: 'resp', position: at } } : {}),
        },
        connectors: {
          c1: { originId: 'caller', destinationId: 'cache' },
          ...(otherTool ? { c2: { originId: 'caller', destinationId: 'other' } } : {}),
        },
      },
    };
  }
  return specData as unknown as ProjectSpecification;
};

const SERVICE = 'services/billing-api';
const MODULE = `${SERVICE}/src/app.module.ts`;
const CLIENT = `${SERVICE}/src/cache.valkey.service.ts`;

describe('genara/valkey clients for NestJS', () => {
  it('writes a client for the tool the service has an arrow to, registers it, adds ioredis and documents the URL', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(withTool()));
    expect(result.errors).toEqual([]);

    const client = store.read(CLIENT)!;
    expect(client).toContain('export class CacheValkeyService extends Redis implements OnModuleDestroy');
    expect(client).toContain("process.env.CACHE_URL ?? 'redis://cache:6379'");
    expect(client).toContain("url.username = 'billing-api';");
    expect(client).toContain('if (process.env.CACHE_PASSWORD) url.password = process.env.CACHE_PASSWORD;');
    expect(client).toContain('super(url.toString());');
    expect(client).not.toMatch(/password: ['"`]/);
    expect(client).toContain('await this.quit();');
    expect(() => new Bun.Transpiler({ loader: 'ts' }).transformSync(client)).not.toThrow();

    const appModule = store.read(MODULE)!;
    expect(appModule).toContain("import { CacheValkeyService } from './cache.valkey.service';");
    expect(appModule).toMatch(/providers: \[[^\]]*CacheValkeyService/);

    expect((JSON.parse(store.read(`${SERVICE}/package.json`)!) as { dependencies: Record<string, string> }).dependencies.ioredis).toMatch(/^\^5\./);
    expect(store.read(`${SERVICE}/.env-example`)).toContain('CACHE_URL=redis://cache:6379\n');
  });

  it('takes an arrow to the tool as a whole as well as one to its resp port', async () => {
    const store = await runStack(new MemoryStore(), stack(withTool({ endpointKey: null })));
    expect(store.errors).toEqual([]);
    const whole = new MemoryStore();
    await runStack(whole, stack(withTool({ endpointKey: null })));
    expect(whole.read(CLIENT)).not.toBeNull();
  });

  it('writes one client per tool, in name order, with its own environment key', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool({ otherTool: true })));
    expect(store.read(CLIENT)).not.toBeNull();
    expect(store.read(`${SERVICE}/src/session-store.valkey.service.ts`)).toContain("process.env.SESSION_STORE_URL ?? 'redis://session-store:6379'");
    expect(store.read(MODULE)).toContain('SessionStoreValkeyService');
    const env = store.read(`${SERVICE}/.env-example`)!;
    expect(env).toContain('CACHE_URL=redis://cache:6379\n');
    expect(env).toContain('SESSION_STORE_URL=redis://session-store:6379\nSESSION_STORE_PASSWORD=\n');
  });

  it('gives a service nothing without an arrow, without the plugin on the tool, or for another endpoint', async () => {
    for (const options of [{ arrow: false }, { valkeyInstalled: false }, { endpointKey: 'grpc' }] as Options[]) {
      const store = new MemoryStore();
      await runStack(store, stack(withTool(options)));
      expect(store.list().some((path) => path.endsWith('.valkey.service.ts'))).toBe(false);
      expect(store.read(MODULE) ?? '').not.toContain('ValkeyService');
    }
  });

  it('registers and documents exactly once across re-renders', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withTool()));
    await runStack(store, stack(withTool()));
    expect(store.read(MODULE)!.split('CacheValkeyService').length - 1).toBe(2);
    expect(store.read(`${SERVICE}/.env-example`)!.split('CACHE_URL=').length - 1).toBe(1);
  });

  it('appends to an env file without a final newline, and leaves a service without one alone', async () => {
    const written: Record<string, string> = {};
    const base = {
      read: async (path: string) => (path.endsWith('app.module.ts') ? "import { Module } from '@nestjs/common';\n@Module({\n  providers: [],\n})\nexport class AppModule {}\n" : path.endsWith('.env-example') ? 'PORT=3000' : null),
      write: async (path: string, content: string) => void (written[path] = content),
      mergeJson: async () => undefined,
    };
    const context = { specData: withTool(), serviceId: 'svc-api', plugins: { all: () => [], has: () => false, get: () => undefined }, config: { options: {} }, log: () => undefined };
    await writeClients({ ...context, workspace: base } as never);
    expect(written[`${SERVICE}/.env-example`]).toBe('PORT=3000\nCACHE_URL=redis://cache:6379\nCACHE_PASSWORD=\n');

    const none: Record<string, string> = {};
    await writeClients({ ...context, workspace: { ...base, read: async (path: string) => (path.endsWith('app.module.ts') ? "import { Module } from '@nestjs/common';\n@Module({\n  providers: [],\n})\nexport class AppModule {}\n" : null), write: async (path: string, content: string) => void (none[path] = content) } } as never);
    expect(none[`${SERVICE}/.env-example`]).toBeUndefined();
  });

  it('stops when the app module is missing', async () => {
    const context = { specData: withTool(), plugins: { all: () => [], has: () => false, get: () => undefined }, config: { options: {} }, log: () => undefined, workspace: { read: async () => null, write: async () => undefined, mergeJson: async () => undefined } };
    await expect(writeClients(context as never)).rejects.toThrow('left no services/billing-api/src/app.module.ts');
  });

  it('writes no client without genara/nestjs in the stack', async () => {
    const store = new MemoryStore();
    const input = stack(withTool());
    input.plugins = input.plugins.filter((plugin) => plugin.manifest.id !== 'genara/nestjs');
    expect((await runStack(store, input)).errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('.valkey.service.ts'))).toBe(false);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(withTool({ otherTool: true })));
  });
});
