import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';
import { MemoryStore } from '../src/kernel/memory-store';
import { SPEC_SNAPSHOT_PATH, writeSpecSnapshot } from '../src/kernel/spec-snapshot';

describe('writeSpecSnapshot', () => {
  it('writes the spec as JSON at the well-known path', () => {
    const store = new MemoryStore();
    const spec = { name: 'p1', slug: 'p1' } as ProjectSpecification;
    writeSpecSnapshot(store, spec);
    expect(JSON.parse(store.read(SPEC_SNAPSHOT_PATH)!)).toEqual(spec);
  });
});
