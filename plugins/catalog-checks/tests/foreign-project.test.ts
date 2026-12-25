import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { MemoryStore } from '@genara-io/engine';
import { diffSnapshots, runStack, stubSpec } from '@genara-io/plugin-testing';
import { CATALOG, listPluginIds, loadStack } from './catalog';
import { CONFORMANCE_SPEC } from './conformance-spec';

// An element names the project that owns it. A specification may hold elements of another project, and no plugin may care:
// what renders depends on the model, never on who owns a part of it.
const programIds = listPluginIds().filter((id) => existsSync(join(CATALOG, id, 'src/apply.ts')));

const ownedBy = (pick: (index: number) => string): ProjectSpecification =>
  Object.fromEntries(
    Object.entries(CONFORMANCE_SPEC).map(([kind, record]) =>
      record === null || typeof record !== 'object' || Array.isArray(record)
        ? [kind, record]
        : [kind, Object.fromEntries(Object.entries(record).map(([id, row], index) => [id, { ...(row as object), projectId: pick(index) }]))],
    ),
  ) as unknown as ProjectSpecification;

async function render(id: string, specData: ProjectSpecification): Promise<MemoryStore> {
  const store = new MemoryStore();
  const services = Object.keys(specData.services ?? {}).map((serviceId) => ({ id: serviceId }));
  expect((await runStack(store, { plugins: await loadStack(id), services, spec: stubSpec(), specData })).errors).toEqual([]);
  return store;
}

describe('elements of another project render like own ones', () => {
  test.each(programIds)('%s', async (id) => {
    const own = await render(id, ownedBy(() => 'own'));
    const mixed = await render(id, ownedBy((index) => (index % 2 === 0 ? 'own' : 'other')));
    // The snapshot of the specification itself is the one file that names the owners.
    expect(diffSnapshots(own.snapshot(), mixed.snapshot())).toEqual(['.genara/spec.json: content differs']);
  });
});
