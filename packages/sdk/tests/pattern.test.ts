import { describe, expect, it } from 'bun:test';
import { findPatternIssue, translatePattern } from '../src/declaration/index.js';

describe('translatePattern', () => {
  it('writes the shorthands RFC 9485 maps and keeps everything else as typed', () => {
    expect(translatePattern('^\\d+.(?:a|b)*$')).toBe('^[0-9]+[^\\n\\r](?:a|b)*$');
    expect(translatePattern('[\\d_]{2,}x{3}y{1,4}')).toBe('[0-9_]{2,}x{3}y{1,4}');
  });

  it('escapes what any engine reads as syntax, inside and outside a class', () => {
    expect(translatePattern('\\]\\}\\{\\-\\/\\.\\$')).toBe('\\]\\}\\{-/\\.\\$');
    expect(translatePattern('[&~^\\]\\\\[-]')).toBe('[\\x26\\x7e\\^\\]\\\\\\[\\-]');
  });

  it('writes control characters and escaped line separators as escapes', () => {
    expect(translatePattern('a\tb\u0001\u007f')).toBe('a\\tb\\x01\\x7f');
    expect(translatePattern('\\u2028[\\u2029\\n\\r]')).toBe('\\u2028[\\u2029\\n\\r]');
    expect(translatePattern('\\u00e9\\P{Lu}')).toBe('é\\P{Lu}');
  });

  it('throws for a pattern with an issue, naming the pattern', () => {
    expect(() => translatePattern('\\w')).toThrow('Pattern "\\\\w": \\w means different characters');
  });

  it('passes on a failure that is not a pattern issue, such as a number from untyped spec JSON', () => {
    expect(() => translatePattern(42 as unknown as string)).toThrow(TypeError);
    expect(() => findPatternIssue(42 as unknown as string)).toThrow(TypeError);
  });
});

describe('findPatternIssue', () => {
  it('refuses a stray ), an unclosed class or group and a dangling backslash', () => {
    expect(findPatternIssue('a\\')?.code).toBe('invalid');
    expect(findPatternIssue('\\p{L')?.code).toBe('category');
    expect(findPatternIssue('[a-\\d]')?.code).toBe('syntax');
    expect(findPatternIssue('\\u12')?.code).toBe('syntax');
  });

  it('refuses inline flags, atomic groups and a repeat on a repeat', () => {
    expect(findPatternIssue('(?:a)(?P<x>b)')?.code).toBe('invalid');
    expect(findPatternIssue('(?i:a)')?.code).toBe('group-modifier');
    expect(findPatternIssue('a{2}*')?.code).toBe('invalid');
    expect(findPatternIssue('a*{')).toEqual({ code: 'syntax', message: 'write \\{ for the character {' });
  });

  it('refuses \\b inside a class as an escape, outside as a word boundary', () => {
    expect(findPatternIssue('[\\b]')?.code).toBe('escape');
    expect(findPatternIssue('\\B')?.code).toBe('word-boundary');
    expect(findPatternIssue('\\k<x>(?<x>a)')?.code).toBe('backreference');
  });

  it('refuses a range with its ends out of order and a repeat count past the cap', () => {
    expect(findPatternIssue('a{100001}')?.code).toBe('too-large');
    expect(findPatternIssue(`${'('.repeat(51)}a${')'.repeat(51)}`)?.code).toBe('too-large');
    expect(findPatternIssue('x'.repeat(501))?.code).toBe('too-long');
  });

  it('accepts a repeated group whose parts cannot be confused', () => {
    expect(findPatternIssue('(\\p{L}|\\p{N}|_)+')).toBeUndefined();
    expect(findPatternIssue('(ab?)+')).toBeUndefined();
    expect(findPatternIssue('([a-z]+;|[0-9]+,)+')).toBeUndefined();
    expect(findPatternIssue('(a+){1}')).toBeUndefined();
  });

  it('refuses a repeated group whose repeat has no separator it alone owns', () => {
    expect(findPatternIssue('([a-z]+\\.?[a-z]*\\.)+')?.code).toBe('nested-repeat');
    expect(findPatternIssue('([^,]+,)+')).toBeUndefined();
    expect(findPatternIssue('(\\p{L}+\\p{N})+')?.code).toBe('nested-repeat');
    expect(findPatternIssue('(a+.)+')?.code).toBe('nested-repeat');
    expect(findPatternIssue('([a-z]+[\\u0000-\\u00ff])+')?.code).toBe('nested-repeat');
  });

  it('assumes overlap where it cannot list the characters', () => {
    expect(findPatternIssue('(.|\\p{L})+')?.code).toBe('overlapping-alternatives');
    expect(findPatternIssue('(\\P{L}|\\p{N})+')?.code).toBe('overlapping-alternatives');
    expect(findPatternIssue('(\\p{N}|[0-9])+')?.code).toBe('overlapping-alternatives');
  });
});
