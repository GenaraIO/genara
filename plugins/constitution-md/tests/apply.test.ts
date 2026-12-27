import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { CONSTITUTION, CONSTITUTION_PATH } from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const stack = (specData = MINI_SPEC): StackInput => ({
  plugins: [
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

describe('genara/constitution-md', () => {
  it('writes CONSTITUTION.md and nothing else', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);
    expect(result.rendered.map((file) => file.path)).toEqual([CONSTITUTION_PATH]);
    expect(store.read(CONSTITUTION_PATH)).toBe(CONSTITUTION);
  });

  it('is independent of the specification', async () => {
    const other = new MemoryStore();
    await runStack(other, stack({ ...MINI_SPEC, name: 'Other', services: {} }));
    expect(other.read(CONSTITUTION_PATH)).toBe(CONSTITUTION);
  });

  it('holds text only: no empty section and no comment that waits for a value', () => {
    expect(CONSTITUTION).not.toContain('<!--');
    for (const section of CONSTITUTION.split('\n## ').slice(1)) expect(section.split('\n').slice(1).join('').trim()).not.toBe('');
  });

  it('is deterministic', async () => {
    await assertDeterministic(stack());
  });
});
