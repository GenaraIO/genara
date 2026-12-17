import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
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

describe('genara/biome', () => {
  it('writes biome.json from the option defaults and merges the pinned binary and the format script', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    expect(JSON.parse(store.read('services/billing-api/biome.json')!)).toEqual({
      $schema: 'https://biomejs.dev/schemas/2.6.11/schema.json',
      formatter: { enabled: true, indentStyle: 'space', indentWidth: 2 },
      javascript: {
        parser: { unsafeParameterDecoratorsEnabled: true },
        formatter: { quoteStyle: 'single', semicolons: 'always', trailingCommas: 'all' },
      },
      linter: { enabled: false },
      assist: { enabled: false },
    });

    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.devDependencies['@biomejs/biome']).toBe('2.6.11');
    expect(pkg.scripts.format).toBe('biome format --write src');
  });

  it('reflects configured options', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ semicolons: false, singleQuote: false, indentWidth: 4, trailingCommas: 'none' }));
    const config = JSON.parse(store.read('services/billing-api/biome.json')!);

    expect(config.formatter.indentWidth).toBe(4);
    expect(config.javascript.formatter).toEqual({ quoteStyle: 'double', semicolons: 'asNeeded', trailingCommas: 'none' });
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('cannot be installed next to genara/prettier: one formatter per service', () => {
    expect(manifest.conflictsWith).toEqual(['genara/prettier']);
  });
});
