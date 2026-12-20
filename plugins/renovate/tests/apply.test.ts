import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module, { renderRenovateConfig } from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// What the repository base wrote as renovate.json5 up to 1.6.0.
const LEGACY = `{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:recommended"],
  "rangeStrategy": "bump"
}
`;

const stack = (options?: Record<string, unknown>): StackInput => ({
  plugins: [
    { manifest, module, config: options ? { options: options as never } : undefined },
  ],
  services: [],
  spec: stubSpec(),
  specData: { name: 'Billing', slug: 'billing' },
});

const written = async (options?: Record<string, unknown>): Promise<string> => {
  const store = new MemoryStore();
  const result = await runStack(store, stack(options));
  expect(result.errors).toEqual([]);
  return store.read('renovate.json5')!;
};

describe('genara/renovate', () => {
  it('writes exactly the file the repository base used to write, with the defaults', async () => {
    expect(await written()).toBe(LEGACY);
  });

  it('declares renovate.json5 as its only owned path', () => {
    expect(manifest.ownedPaths).toEqual(['renovate.json5']);
  });

  it('writes the chosen options as valid JSON', async () => {
    const text = await written({
      rangeStrategy: 'replace',
      schedule: ['before 5am on monday'],
      timezone: 'Europe/Berlin',
      automerge: true,
      labels: ['dependencies', 'renovate'],
      ignorePaths: ['**/legacy/**'],
      prConcurrentLimit: 5,
    });
    expect(JSON.parse(text)).toEqual({
      $schema: 'https://docs.renovatebot.com/renovate-schema.json',
      extends: ['config:recommended'],
      rangeStrategy: 'replace',
      schedule: ['before 5am on monday'],
      timezone: 'Europe/Berlin',
      automerge: true,
      labels: ['dependencies', 'renovate'],
      ignorePaths: ['**/legacy/**'],
      prConcurrentLimit: 5,
    });
  });

  it('leaves the time zone out when there is no schedule', () => {
    expect(JSON.parse(renderRenovateConfig({ timezone: 'Europe/Berlin' }))).not.toHaveProperty('timezone');
  });

  it('leaves automerge, labels, paths and the limit out at their defaults', () => {
    const parsed = JSON.parse(renderRenovateConfig({ automerge: false, labels: [], ignorePaths: [], prConcurrentLimit: 0 }));
    expect(Object.keys(parsed)).toEqual(['$schema', 'extends', 'rangeStrategy']);
  });

  it('falls back to bump for a range strategy it does not know', () => {
    expect(JSON.parse(renderRenovateConfig({ rangeStrategy: 'rm -rf' })).rangeStrategy).toBe('bump');
  });

  it('keeps hostile text inside the JSON string and drops empty entries', () => {
    const parsed = JSON.parse(renderRenovateConfig({ labels: ['a"b', '  ', 'c\\d'] }));
    expect(parsed.labels).toEqual(['a"b', 'c\\d']);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack({ schedule: ['before 5am on monday'], automerge: true }));
  });
});
