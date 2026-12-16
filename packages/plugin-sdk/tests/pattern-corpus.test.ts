import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { buildTextCheckPattern, type ConstraintName } from '../src/declaration/core/constraints.js';
import {
  DATE_PATTERN,
  findPatternIssue,
  formatTypescriptRegex,
  PYTHON,
  TIME_PATTERN,
  translatePattern,
} from '../src/declaration/index.js';

type CorpusEntry = {
  pattern: string;
  note: string;
  textCheck?: Partial<Record<ConstraintName, string>>;
  constant?: 'DATE_PATTERN' | 'TIME_PATTERN';
  matches: string[];
  rejects: string[];
};

type Corpus = { patterns: CorpusEntry[]; unsupported: { pattern: string; code: string }[] };

// The same file io.genara.pydantic runs through real pydantic; a third language reads it too.
const corpus = JSON.parse(readFileSync(join(import.meta.dir, 'fixtures/pattern-corpus.json'), 'utf8')) as Corpus;

const CONSTANTS = { DATE_PATTERN, TIME_PATTERN };

// The rendered literal, evaluated as the generated TypeScript would evaluate it.
const evaluateLiteral = (literal: string): RegExp => new Function(`return ${literal};`)() as RegExp;

describe('the pattern corpus in JavaScript', () => {
  it.each(corpus.patterns.map((entry) => [entry.pattern, entry] as const))('%s', (_, entry) => {
    expect(findPatternIssue(entry.pattern)).toBeUndefined();
    const regex = evaluateLiteral(formatTypescriptRegex(translatePattern(entry.pattern)));
    const schema = z.string().regex(regex);
    for (const value of entry.matches) {
      expect({ value, test: regex.test(value), match: value.match(regex) !== null, zod: schema.safeParse(value).success }).toEqual({
        value,
        test: true,
        match: true,
        zod: true,
      });
    }
    for (const value of entry.rejects) {
      expect({ value, test: regex.test(value), match: value.match(regex) !== null, zod: schema.safeParse(value).success }).toEqual({
        value,
        test: false,
        match: false,
        zod: false,
      });
    }
  });

  it('holds the exact pattern buildTextCheckPattern writes for each text check', () => {
    const checks = corpus.patterns.filter((entry) => entry.textCheck);
    expect(checks.length).toBeGreaterThan(0);
    for (const entry of checks) {
      const [name, text] = Object.entries(entry.textCheck!)[0] as [ConstraintName, string];
      expect(buildTextCheckPattern(name, text)).toBe(entry.pattern);
    }
  });

  it('holds the exported date and time patterns', () => {
    const constants = corpus.patterns.filter((entry) => entry.constant);
    expect(constants.map((entry) => entry.constant).sort()).toEqual(['DATE_PATTERN', 'TIME_PATTERN']);
    for (const entry of constants) expect(CONSTANTS[entry.constant!]).toBe(entry.pattern);
  });

  it('writes each translated pattern as a Python string that reads back unchanged', () => {
    for (const entry of corpus.patterns) {
      const translated = translatePattern(entry.pattern);
      expect(JSON.parse(PYTHON.regexLiteral(translated))).toBe(translated);
    }
  });

  it.each(corpus.unsupported.map((entry) => [entry.pattern, entry.code] as const))('refuses %p as %s', (pattern, code) => {
    expect(findPatternIssue(pattern)?.code).toBe(code as never);
  });
});
