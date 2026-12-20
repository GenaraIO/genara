import { describe, expect, it } from 'bun:test';
import { parseManifestV2, satisfies } from '@genara-io/plugin-sdk';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';
import { POSTGRES_VERSIONS } from '../src/versions';
// The schema version orchestrateExport validates engines.spec against; not resolvable as a package here.
import { SPEC_VERSION } from '@genara-io/model';

describe('io.genara.postgresql manifest', () => {
  it('plugin.json is the output of src/manifest.ts', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('engines.spec accepts the current SPEC_VERSION', () => {
    expect(satisfies(SPEC_VERSION, committed.engines.spec)).toBe(true);
  });

  it('lays out the relational databases and offers PostgreSQL with arrays, bound to the project, with the groups option', () => {
    expect(committed.contributes.databaseLayout).toEqual({ kinds: ['relational'] });
    expect(committed.contributes.persistence).toHaveLength(1);
    expect(committed.contributes.persistence[0]).toMatchObject({ id: 'postgresql', scope: 'relational', binding: 'project', listTypes: [{ id: 'array' }] });
    expect(committed.contributes.options).toEqual([
      expect.objectContaining({ key: 'groups', kind: 'groups', of: 'databases', default: [] }),
      expect.objectContaining({ key: 'version', kind: 'enum', default: '17.12', changeWarning: expect.stringContaining('no way back') }),
    ]);
  });

  it('offers exactly the versions it pins', () => {
    const option = committed.contributes.options.find((entry) => entry.key === 'version') as { values: { value: string }[] };
    expect(option.values.map((entry) => entry.value)).toEqual(Object.keys(POSTGRES_VERSIONS));
  });

  it('depends on no other plugin and owns no Prisma path', () => {
    expect(committed.dependencies).toEqual({});
    expect([...committed.ownedPaths, ...committed.appendPaths].some((path) => path.includes('prisma'))).toBe(false);
  });
});
