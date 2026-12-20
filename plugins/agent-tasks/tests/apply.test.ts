import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { INSTRUCTIONS, REQUIREMENTS_PATH, TASKS_DIR } from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

type Spec = typeof MINI_SPEC;
const stack = (specData: Spec = MINI_SPEC): StackInput => ({
  plugins: [
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

async function render(specData?: Spec): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return store;
}

describe('genara/agent-tasks', () => {
  it('writes one requirements file, stamped with the newest spec timestamp', async () => {
    const store = await render();
    expect(store.list().filter((path) => path.startsWith(`${TASKS_DIR}/`))).toEqual([REQUIREMENTS_PATH]);
    const text = store.read(REQUIREMENTS_PATH)!;
    expect(text).toContain('# Requirements as of 20260101T000000Z');
    expect(text).toContain(INSTRUCTIONS);
    expect(text).toContain('- Services: billing-api');
    expect(text).toContain('- Data types: Customer, Invoice');
    expect(text).toContain('`POST /invoices` (createInvoice)');
  });

  it('follows the spec: a renamed data type and a newer stamp land in the same file', async () => {
    const next = structuredClone(MINI_SPEC) as unknown as { dataTypes: Record<string, { name: string; updatedAt: string }> };
    next.dataTypes['dt-customer']!.name = 'Client';
    next.dataTypes['dt-customer']!.updatedAt = '2026-02-03T04:05:06.789Z';
    const text = (await render(next as unknown as Spec)).read(REQUIREMENTS_PATH)!;
    expect(text).toContain('# Requirements as of 20260203T040506Z');
    expect(text).toContain('- Data types: Client, Invoice');
  });

  it('copes with a spec that has nothing', async () => {
    expect((await render({} as Spec)).read(REQUIREMENTS_PATH)).toContain(
      '# Requirements as of 19700101T000000Z',
    );
    expect((await render({} as Spec)).read(REQUIREMENTS_PATH)).toContain(
      '- Project: —\n- Services: —\n- Data types: —\n\n## Endpoints\n\n—\n',
    );
  });

  it('is deterministic', async () => {
    await assertDeterministic(stack());
  });
});
