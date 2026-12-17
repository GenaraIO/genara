import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryStore, treeFingerprint, type LoadedPlugin } from '@genara-io/engine';
import { diffSnapshots, runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { CATALOG, listPluginIds, loadStack } from './catalog';

// One check for the whole catalog, so no plugin has to repeat it: same spec in, same bytes out.
const programIds = listPluginIds().filter((id) => existsSync(join(CATALOG, id, 'src/apply.ts')));

async function render(store: MemoryStore, plugins: LoadedPlugin[]): Promise<void> {
  const result = await runStack(store, {
    plugins,
    services: [{ id: 'svc-api' }],
    spec: stubSpec(),
    specData: MINI_SPEC,
  });
  expect(result.errors).toEqual([]);
}

describe('every catalog plugin renders reproducibly', () => {
  test('the catalog is not empty', () => {
    expect(programIds.length).toBeGreaterThan(0);
  });

  test.each(programIds)('%s: the same spec twice gives byte-identical trees', async (id) => {
    const plugins = await loadStack(id);
    const first = new MemoryStore();
    const second = new MemoryStore();
    await render(first, plugins);
    await render(second, plugins);
    expect(diffSnapshots(first.snapshot(), second.snapshot())).toEqual([]);
    expect(treeFingerprint(second)).toBe(treeFingerprint(first));
  });

  test.each(programIds)('%s: rendering over its own output changes nothing', async (id) => {
    const plugins = await loadStack(id);
    const store = new MemoryStore();
    await render(store, plugins);
    const before = store.snapshot();
    await render(store, plugins);
    expect(diffSnapshots(before, store.snapshot())).toEqual([]);
  });
});
