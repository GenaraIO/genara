import { describe, expect, it } from 'bun:test';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';
// The schema version orchestrateExport validates engines.spec against; not resolvable as a package here.
import { SPEC_VERSION } from '@genara-io/model';

describe('io.genara.kafka manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema and sits in the messaging category', () => {
    const parsed = parseManifestV2(committed);
    expect(parsed.ok).toBe(true);
    expect(committed.category).toBe('messaging');
  });

  it('engines.spec accepts the current SPEC_VERSION', () => {
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });
});
