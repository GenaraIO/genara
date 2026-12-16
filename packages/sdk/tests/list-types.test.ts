import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/sdk-spec';
import type { AppliedPluginInfo, AppliedPlugins } from '../src/context.js';
import { assertListColumnsServed, findListTypes, findUnservedListColumns } from '../src/list-types.js';
import { parseManifestV2 } from '../src/manifest.js';

const offer = { id: 'postgresql', scope: 'relational', binding: 'project', name: 'PostgreSQL', mark: 'Pg', description: 'Tables.', listTypes: [{ id: 'array', name: 'List', elementTypes: ['text', 'uuid'] }] };
const manifest = (id: string, persistence: unknown[]) => {
  const parsed = parseManifestV2({ manifestVersion: 2, id, version: '1.0.0', displayName: id, description: 'd', vendor: 'v', category: 'persistence', engines: { genara: '^2.0.0' }, main: 'src/apply.ts', ownedPaths: [], dependencies: {}, extends: {}, compatibleWith: {}, conflictsWith: [], target: 'project', contributes: { persistence } });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.manifest;
};
const applied = (infos: AppliedPluginInfo[]): AppliedPlugins => ({ has: (id) => infos.some((info) => info.id === id), get: (id) => infos.find((info) => info.id === id), all: () => infos });
const postgres: AppliedPluginInfo = { id: 'genara/monolith-postgres', version: '1.0.0', manifest: manifest('genara/monolith-postgres', [offer]) };
const sqlite: AppliedPluginInfo = { id: 'genara/monolith-sqlite', version: '1.0.0', manifest: manifest('genara/monolith-sqlite', [{ ...offer, id: 'sqlite', listTypes: undefined }]) };

const spec = (listType: string | undefined, type = 'text', installed: unknown[] = []) =>
  ({
    databases: { 'db-a': { name: 'a' }, 'db-b': { name: 'b' } },
    tables: {
      't-a': { name: 'posts', databaseId: 'db-a', columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'tags', type, ...(listType ? { listType } : {}) }], foreignKeys: [] },
    },
    plugins: installed,
  }) as unknown as ProjectSpecification;

describe('findListTypes', () => {
  it('names a list type by the pin of its plugin when the plugin has one', () => {
    const pinned: AppliedPluginInfo = { ...postgres, artifactId: '0b6f2a3e-4c5d-4e6f-8a7b-000000000001/monolith-postgres' };
    expect(findListTypes(spec(undefined), applied([pinned]), 'db-a').map((entry) => entry.ref)).toEqual([
      '0b6f2a3e-4c5d-4e6f-8a7b-000000000001/monolith-postgres/array',
    ]);
  });

  it('lists what an installed persistence plugin offers for a database of its scope', () => {
    expect(findListTypes(spec(undefined), applied([postgres]), 'db-a').map((entry) => entry.ref)).toEqual(['genara/monolith-postgres/array']);
  });

  it('offers nothing from a plugin without list types', () => {
    expect(findListTypes(spec(undefined), applied([sqlite]), 'db-a')).toEqual([]);
  });

  it('skips a database a database-bound installation is not scoped to, and an unknown database', () => {
    const bound: AppliedPluginInfo = { id: 'genara/pg-bound', version: '1.0.0', manifest: manifest('genara/pg-bound', [{ ...offer, binding: 'database' }]) };
    const scoped = spec(undefined, 'text', [{ id: 'genara/pg-bound', databaseIds: ['db-b'] }]);
    expect(findListTypes(scoped, applied([bound]), 'db-a')).toEqual([]);
    expect(findListTypes(scoped, applied([bound]), 'db-b')).toHaveLength(1);
    expect(findListTypes(scoped, applied([bound]), 'db-missing')).toEqual([]);
  });

  it('lets a project-bound offer serve every database whatever the scope says', () => {
    const scoped = spec(undefined, 'text', [{ id: 'genara/monolith-postgres', databaseIds: ['db-b'] }]);
    expect(findListTypes(scoped, applied([postgres]), 'db-a')).toHaveLength(1);
  });
});

describe('findUnservedListColumns', () => {
  it('accepts a column whose list type an installed plugin offers for its element type', () => {
    expect(findUnservedListColumns(spec('genara/monolith-postgres/array'), applied([postgres]))).toEqual([]);
  });

  it('ignores a column without a list type', () => {
    expect(findUnservedListColumns(spec(undefined), applied([sqlite]))).toEqual([]);
  });

  it('names a column whose list type nobody offers', () => {
    expect(findUnservedListColumns(spec('genara/monolith-postgres/array'), applied([sqlite]))[0]).toContain('table "posts", column "tags"');
  });

  it('checks only the given databases', () => {
    expect(findUnservedListColumns(spec('genara/monolith-postgres/array'), applied([sqlite]), ['db-b'])).toEqual([]);
    expect(findUnservedListColumns(spec('genara/monolith-postgres/array'), applied([sqlite]), ['db-a'])).toHaveLength(1);
  });

  it('names a column whose element type the list type does not hold', () => {
    expect(findUnservedListColumns(spec('genara/monolith-postgres/array', 'jsonb'), applied([postgres]))[0]).toContain('holds no list of jsonb');
  });
});

describe('assertListColumnsServed', () => {
  it('throws with every problem and passes when there is none', () => {
    expect(() => assertListColumnsServed(spec('genara/monolith-postgres/array'), applied([sqlite]))).toThrow('list columns without a list type');
    expect(() => assertListColumnsServed(spec('genara/monolith-postgres/array'), applied([postgres]))).not.toThrow();
  });
});
