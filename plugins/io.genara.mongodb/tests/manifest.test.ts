import { describe, expect, it } from 'bun:test';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';
// The schema version orchestrateExport validates engines.spec against; not resolvable as a package here.
import { SPEC_VERSION } from '@genara-io/model';

describe('io.genara.mongodb manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('engines.spec accepts the current SPEC_VERSION', () => {
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });

  it('lays out the collection databases and offers MongoDB bound to the project', () => {
    expect(committed.contributes.databaseLayout).toEqual({ kinds: ['collection'] });
    expect(committed.contributes.persistence).toHaveLength(1);
    expect(committed.contributes.persistence[0]).toMatchObject({ id: 'mongodb', scope: 'collection', binding: 'project' });
  });

  it('depends on no other plugin and writes no Mongoose code', () => {
    expect(committed.dependencies).toEqual({});
    expect(committed.ownedPaths.some((path) => path.startsWith('src/'))).toBe(false);
  });
});
