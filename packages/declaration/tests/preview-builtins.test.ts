import { describe, expect, it } from 'bun:test';
import { builtinDeclarationStyleIds, builtinModelStyleIds, findBuiltinLanguage, isBuiltinDeclarationStyle } from '../src/index.js';

describe('built-in styles', () => {
  it('knows the default language styles and refuses plugin styles', () => {
    expect(builtinDeclarationStyleIds()).toContain('interface');
    expect(isBuiltinDeclarationStyle('interface')).toBe(true);
    expect(isBuiltinDeclarationStyle('zod')).toBe(false);
    expect(isBuiltinDeclarationStyle('interface', 'nope')).toBe(false);
  });

  it('lists model shapes without enum spellings and finds their language', () => {
    expect(builtinModelStyleIds('go')).toEqual(['struct']);
    expect(builtinModelStyleIds('nope')).toEqual([]);
    expect(findBuiltinLanguage('struct')).toBe('go');
    expect(findBuiltinLanguage('enum')).toBeUndefined();
  });
});
