import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const stack = (config?: Record<string, unknown>): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module, config: config ? { options: config as never } : undefined },
  ],
  services: [],
  spec: stubSpec(),
  specData: MINI_SPEC,
});

describe('genara/prettier', () => {
  it('writes the config from option defaults and merges the format script', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const rc = JSON.parse(store.read('services/billing-api/.prettierrc')!);
    expect(rc).toEqual({ semi: true, singleQuote: true, tabWidth: 2, trailingComma: 'all' });

    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.devDependencies.prettier).toBe('^3.4.2');
    expect(pkg.scripts.format).toContain('prettier --write');
  });

  it('reflects configured options', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ semi: false, tabWidth: 4 }));
    const rc = JSON.parse(store.read('services/billing-api/.prettierrc')!);
    expect(rc.semi).toBe(false);
    expect(rc.tabWidth).toBe(4);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('rewrites .prettierignore when the service itself changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write('services/billing-api/.prettierignore', '# hand-edited\n');

    await runStack(store, {
      ...stack(),
      specData: {
        ...MINI_SPEC,
        services: {
          ...MINI_SPEC.services,
          'svc-api': { ...MINI_SPEC.services['svc-api'], description: 'Updated.' },
        },
      } as never,
    });

    expect(store.read('services/billing-api/.prettierignore')).not.toBe('# hand-edited\n');
  });
});
