import { describe, expect, it } from 'bun:test';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import committed from '../plugin.json';
import { manifestSource } from '../src/manifest';
import { RECOGNIZES } from '../src/recognizes';
import { IMPORTS_BY_TYPE, PYDANTIC_TYPES, SELECTOR, SHAPE, STYLE } from '../src/types';

describe('io.genara.pydantic manifest', () => {
  it('plugin.json is the output of src/manifest.ts (run `bun run manifest` after a change)', () => {
    expect(committed).toEqual(manifestSource as never);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('renders every type in the table, and only those', () => {
    const { typeMappings, modelDeclaration, declarationStyles } = manifestSource.contributes;

    for (const [id, type] of Object.entries(PYDANTIC_TYPES)) {
      expect(typeMappings[id]![SELECTOR]!.type).toBe(type);
    }
    expect(Object.keys(typeMappings)).toHaveLength(Object.keys(PYDANTIC_TYPES).length);

    // The frontend renders this declaration through plugin-sdk/declaration; a second,
    // hand-kept copy of it under the style is what used to drift.
    expect(modelDeclaration.strategy).toBe(SELECTOR.split('+')[1]!);
    expect(declarationStyles[0]).not.toHaveProperty('preview');
  });

  // Two of the eight need an import; the other six must not carry an empty one.
  it('gives a type its import only where the table says so', () => {
    const { typeMappings } = manifestSource.contributes;

    for (const id of Object.keys(PYDANTIC_TYPES)) {
      const mapping = typeMappings[id]![SELECTOR]! as { imports?: readonly string[] };
      expect(mapping.imports).toEqual(IMPORTS_BY_TYPE[id as keyof typeof PYDANTIC_TYPES]);
    }
  });

  it('keeps the rendered shape in one place', () => {
    const { modelDeclaration } = manifestSource.contributes;

    expect(modelDeclaration.id).toBe(STYLE);
    expect(modelDeclaration.header).toBe(SHAPE.header);
    expect(modelDeclaration.optionalTemplate).toBe(SHAPE.optionalTemplate);
  });

  // The importer inverts typeMappings to read Python back. Where two spec types share one Python
  // name, the inverse is ambiguous — and silently wrong without an entry here.
  it('resolves every ambiguity the type table creates', () => {
    const byNative = new Map<string, string[]>();
    for (const [id, type] of Object.entries(PYDANTIC_TYPES)) {
      byNative.set(type, [...(byNative.get(type) ?? []), id]);
    }

    for (const [type, ids] of byNative) {
      if (ids.length < 2) continue;
      expect(RECOGNIZES.preferOnRead[type]).toBeDefined();
      expect(ids).toContain(RECOGNIZES.preferOnRead[type]!);
    }
  });

  it('names only spec types the table knows', () => {
    const known = new Set(Object.keys(PYDANTIC_TYPES));
    for (const id of Object.values(RECOGNIZES.alsoReads)) expect(known.has(id)).toBe(true);
    for (const id of Object.values(RECOGNIZES.preferOnRead)) expect(known.has(id)).toBe(true);
  });

  // Formats are constraints, not types: what the generator writes for `format:x` reads back as format x.
  it('reads back every format type the constraint table writes', () => {
    const written = Object.entries(manifestSource.contributes.constraintMappings)
      .filter(([key]) => key.startsWith('format:'))
      .map(([key, mapping]) => [(mapping as Record<string, { type?: string }>)[SELECTOR]?.type, key.slice('format:'.length)]);
    // `date` comes from the Python profile's own table and reads as DATE, a date without a time.
    const { date, ...own } = RECOGNIZES.formats;
    expect(date).toBe('date');
    expect(RECOGNIZES.alsoReads.date).toBe('DATE');
    expect(Object.entries(own).sort()).toEqual(written.sort() as never);
    for (const native of Object.keys(own)) expect(RECOGNIZES.alsoReads[native]).toBe('STRING');
  });

  it('declares the base classes its own apply program writes', () => {
    expect(RECOGNIZES.objectFns).toContain('BaseModel');
    expect(SHAPE.header).toContain('BaseModel');
  });
});
