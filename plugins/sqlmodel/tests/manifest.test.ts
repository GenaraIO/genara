import { describe, expect, it } from 'bun:test';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import committed from '../plugin.json';
import { manifestSource } from '../src/manifest';
import { RECOGNIZES } from '../src/recognizes';
import {
  IMPORTS_BY_TYPE,
  SELECTOR,
  SHAPE,
  SQLMODEL_TYPES,
  STYLE,
  type SpecTypeId,
} from '../src/types';

describe('io.genara.sqlmodel manifest', () => {
  // Through JSON, because that is what plugin.json is: an optional field the source declares and
  // the file carries concretely is the same value, and only the types disagree.
  it('plugin.json is the output of src/manifest.ts (run `bun run manifest` after a change)', () => {
    expect(committed).toEqual(JSON.parse(JSON.stringify(manifestSource)));
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('renders every type in the table, and only those', () => {
    const { typeMappings, modelDeclaration, declarationStyles } = manifestSource.contributes;

    for (const [id, type] of Object.entries(SQLMODEL_TYPES)) {
      expect(typeMappings[id as SpecTypeId][SELECTOR].type).toBe(type);
    }
    expect(Object.keys(typeMappings)).toHaveLength(Object.keys(SQLMODEL_TYPES).length);
    expect(modelDeclaration.strategy).toBe(STYLE);
    expect(declarationStyles[0]).not.toHaveProperty('preview');
  });

  it('carries the import every type that needs one declares', () => {
    for (const [id, imports] of Object.entries(IMPORTS_BY_TYPE)) {
      expect(manifestSource.contributes.typeMappings[id as SpecTypeId][SELECTOR].imports).toEqual(
        imports,
      );
    }
  });

  // A data type is a schema. `table=True` without a primary key failed at import, every time (GENA-144).
  it('writes a model, not a table', () => {
    expect(SHAPE.header).toBe('class {TypeName}(SQLModel):');
    expect(RECOGNIZES.objectFns).toEqual(['SQLModel']);
    expect(RECOGNIZES.kind).toBe('annotation');
  });

  // Measured against the official FastAPI template: 18 SQLModel tables and one pydantic payload
  // in the same repository, so refusing to stand beside it would be wrong.
  it('stands beside pydantic rather than replacing it', () => {
    expect(manifestSource.conflictsWith).toEqual([]);
    // As an array: toHaveProperty reads the dots in a plugin id as a path.
    expect(manifestSource.compatibleWith).toHaveProperty(['genara/pydantic']);
  });

  // What the spec cannot hold is reported against the field, never dropped in silence.
  it('names the column keywords the spec has no home for', () => {
    expect(RECOGNIZES.unmappable).toContain('primary_key');
    expect(RECOGNIZES.unmappable).toContain('foreign_key');
  });
});
