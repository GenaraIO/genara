import { describe, expect, it } from 'bun:test';
import { matchesOwnedPath, strayPath } from '../src/kernel/owned-paths';

describe('matchesOwnedPath', () => {
  it('matches a literal path exactly, not a neighbour or a prefix', () => {
    expect(matchesOwnedPath('services/a/package.json', 'services/a/package.json')).toBe(true);
    expect(matchesOwnedPath('services/a/package.json', 'services/b/package.json')).toBe(false);
    expect(matchesOwnedPath('a/b', 'a/bc')).toBe(false);
    expect(matchesOwnedPath('a/bc', 'a/b')).toBe(false);
    expect(matchesOwnedPath('a/b', 'a/b/c')).toBe(false);
  });

  it('keeps "*" inside one segment', () => {
    expect(matchesOwnedPath('services/*/package.json', 'services/user/package.json')).toBe(true);
    expect(matchesOwnedPath('services/*/package.json', 'services/a/b/package.json')).toBe(false);
    expect(matchesOwnedPath('services/*/src/dto/*.dto.ts', 'services/a/src/dto/create.dto.ts')).toBe(true);
    expect(matchesOwnedPath('services/*/src/dto/*.dto.ts', 'services/a/src/dto/create.ts')).toBe(false);
  });

  it('treats regex metacharacters literally', () => {
    expect(matchesOwnedPath('tsconfig.build.json', 'tsconfig.build.json')).toBe(true);
    expect(matchesOwnedPath('tsconfig.build.json', 'tsconfigXbuildXjson')).toBe(false);
    expect(matchesOwnedPath('.gitlab-ci(1).yml', '.gitlab-ci(1).yml')).toBe(true);
  });

  it('lets "**" span any number of segments, including none', () => {
    expect(matchesOwnedPath('**', 'anything/at/all.ts')).toBe(true);
    expect(matchesOwnedPath('docs/**/README.md', 'docs/README.md')).toBe(true);
    expect(matchesOwnedPath('docs/**/README.md', 'docs/a/b/README.md')).toBe(true);
    expect(matchesOwnedPath('docs/**/README.md', 'other/README.md')).toBe(false);
  });
});

describe('strayPath', () => {
  it('names the first path no entry covers', () => {
    expect(strayPath(['src/*.ts'], ['src/a.ts', 'README.md', 'x.md'])).toBe('README.md');
    expect(strayPath(['src/*.ts', 'README.md'], ['src/a.ts', 'README.md'])).toBeUndefined();
    expect(strayPath([], ['a'])).toBe('a');
  });
});
