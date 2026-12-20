import { describe, expect, it } from 'bun:test';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';
// The schema version orchestrateExport validates engines.spec against; not resolvable as a package here.
import { SPEC_VERSION } from '@genara-io/model';

describe('io.genara.sqlite manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('engines.spec accepts the current SPEC_VERSION', () => {
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });

  it('offers SQLite as a project-bound relational store and the groups option over databases', () => {
    expect(committed.contributes.persistence).toHaveLength(1);
    expect(committed.contributes.persistence[0]).toMatchObject({ id: 'sqlite', scope: 'relational', binding: 'project' });
    expect(committed.contributes.options).toEqual([expect.objectContaining({ key: 'groups', kind: 'groups', of: 'databases', default: [] })]);
  });

  it('depends on no language plugin', () => {
    expect(committed.dependencies).toEqual({});
  });
});
