import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildVocabulary, mergeSelectorTables, resolveType } from '../src/template/vocabulary';
import defaults from '../src/template/class-validator-defaults.json';

describe('class-validator decorators from its plugin manifest', () => {
  // Read from disk, not imported: a plugin imports no other plugin, its copy has to match all the same.
  it('carries the class-validator manifest tables unchanged', () => {
    const manifest = JSON.parse(readFileSync(join(import.meta.dir, '../../io.genara.class-validator/plugin.json'), 'utf8'));
    expect(defaults).toEqual({
      typeMappings: manifest.contributes.typeMappings,
      constraintMappings: manifest.contributes.constraintMappings,
    });
  });

  it('renders the default style with them, the class-transformer @Type on a DATE included', () => {
    const resolved = resolveType(buildVocabulary(), 'DATE');
    expect(resolved.annotations).toEqual(['IsDate']);
    expect(resolved.externalAnnotations).toEqual([{ name: 'Type', argument: '() => Date' }]);
    expect(resolved.imports).toEqual(["import { Type } from 'class-transformer';"]);
  });

  it('lets an installed plugin replace a selector and keeps the others', () => {
    const merged = mergeSelectorTables(
      { STRING: { 'typescript+class-validator': { annotations: ['IsString'] } } },
      { STRING: { 'typescript+class-validator': { annotations: ['IsNotEmpty'] }, 'typescript+zod': { type: 'z.string()' } } },
    );
    expect(merged.STRING).toEqual({
      'typescript+class-validator': { annotations: ['IsNotEmpty'] },
      'typescript+zod': { type: 'z.string()' },
    });
  });
});
