import { describe, expect, it } from 'bun:test';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';

describe('genara/renovate manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('is a root of its own: it depends on and extends nothing', () => {
    expect(committed.dependencies).toEqual({});
    expect(committed.extends).toEqual({});
  });
});
