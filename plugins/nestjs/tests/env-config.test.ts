import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
const at = '2026-01-01T00:00:00.000Z';

const withVariables = {
  ...MINI_SPEC,
  variables: {
    'v-key': { id: 'v-key', createdAt: at, updatedAt: at, name: 'apiKey', description: 'Upstream API key.', value: '', kind: 'secret' },
    'v-url': { id: 'v-url', createdAt: at, updatedAt: at, name: 'databaseUrl', value: '', kind: 'plaintext' },
    'v-level': { id: 'v-level', createdAt: at, updatedAt: at, name: 'logLevel', value: 'info', kind: 'plaintext' },
    'v-other': { id: 'v-other', createdAt: at, updatedAt: at, name: 'unrelated', value: '', kind: 'plaintext' },
  },
  variableServiceAssociations: {
    'a-1': { id: 'a-1', createdAt: at, updatedAt: at, serviceId: 'svc-api', variableId: 'v-key' },
    'a-2': { id: 'a-2', createdAt: at, updatedAt: at, serviceId: 'svc-api', variableId: 'v-url' },
    'a-3': { id: 'a-3', createdAt: at, updatedAt: at, serviceId: 'svc-other', variableId: 'v-other' },
    'a-4': { id: 'a-4', createdAt: at, updatedAt: at, serviceId: 'svc-api', variableId: 'v-level' },
  },
} as never;

const stack = (specData: unknown = withVariables): StackInput => ({
  plugins: [{ manifest, module }],
  services: [],
  spec: stubSpec(),
  specData: specData as never,
});

const ENV = 'services/billing-api/src/config/env.ts';
const MAIN = 'services/billing-api/src/main.ts';

describe('genara/nestjs validated environment', () => {
  it('renders one required key per variable bound to the service, sorted', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const env = store.read(ENV)!;
    expect(env.indexOf('API_KEY: z.string().min(1)')).toBeLessThan(env.indexOf('DATABASE_URL: z.string().min(1)'));
    expect(env).toContain('/** Upstream API key. Secret — never log it. */');
    expect(env).not.toContain('UNRELATED');
    expect(env).toContain('export function loadEnv(');
    // File delivery (io.genara.openbao, mode file): one file per key under SECRETS_DIR.
    expect(env).toContain('const dir = source.SECRETS_DIR;');
    expect(env).toContain("readFileSync(file, 'utf8').trim()");
    expect(JSON.parse(store.read('services/billing-api/package.json')!).dependencies.zod).toBe('^4.4.3');
  });

  it('keeps a description with "*/" inside its comment, so no spec text becomes code', async () => {
    const store = new MemoryStore();
    const hostile = structuredClone(withVariables) as unknown as { variables: Record<string, Record<string, unknown>> };
    hostile.variables['v-key']!.description = 'end */ process.exit(1); /* again';
    await runStack(store, stack(hostile));

    const env = store.read(ENV)!;
    expect(env).toContain('/** end *\\/ process.exit(1); /* again Secret — never log it. */');
    expect(env.split('*/').length).toBe(env.split('/**').length);
  });

  it('gives a plaintext variable its value as the default and a secret none', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    const env = store.read(ENV)!;
    expect(env).toContain('LOG_LEVEL: z.string().min(1).default("info"),');
    expect(env).toContain('API_KEY: z.string().min(1),');
    expect(env).not.toContain('API_KEY: z.string().min(1).default');
  });

  it('prefers the service own value over the project default', async () => {
    const store = new MemoryStore();
    const own = structuredClone(withVariables) as unknown as { variableServiceAssociations: Record<string, Record<string, unknown>> };
    own.variableServiceAssociations['a-4']!.overrideValue = 'debug';
    await runStack(store, stack(own));

    expect(store.read(ENV)!).toContain('LOG_LEVEL: z.string().min(1).default("debug"),');
  });

  it('weaves loadEnv() into main.ts before app.listen, exactly once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());

    const main = store.read(MAIN)!;
    expect(main).toContain("import { loadEnv } from './config/env';");
    expect(main.indexOf('loadEnv();')).toBeLessThan(main.indexOf('app.listen('));
    expect(main.split('loadEnv()').length - 1).toBe(1);
  });

  it('writes nothing for a service without variables', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(MINI_SPEC));
    expect(store.read(ENV)).toBeNull();
    expect(store.read(MAIN)).not.toContain('loadEnv');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
