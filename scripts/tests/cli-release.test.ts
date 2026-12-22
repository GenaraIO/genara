import { describe, expect, it } from 'bun:test';
import { compareVersions, decide, differs, nextPatch, type Released } from '../cli-release';

const npm = (entries: Record<string, Partial<Released>>): Map<string, Released> =>
  new Map(Object.entries(entries).map(([name, released]) => [name, { published: released.published ?? [], staged: released.staged ?? [] }]));

describe('the version the command line goes out with', () => {
  it('is the repository one when it is newer than npm, or nothing of it is there', () => {
    expect(decide('0.4.0', npm({ cli: { published: ['0.0.0-stage', '0.3.2'] }, sync: { published: ['0.3.2'] } }))).toMatchObject({ kind: 'release', version: '0.4.0' });
    expect(decide('0.3.0', npm({ cli: {}, sync: {} }))).toMatchObject({ kind: 'release', version: '0.3.0' });
  });

  it('is compared with the newest on npm when the repository is not newer', () => {
    expect(decide('0.3.0', npm({ cli: { published: ['0.2.0', '0.3.0', '0.3.1'] }, sync: { published: ['0.3.1'] } }))).toEqual({ kind: 'compare', version: '0.3.1' });
  });

  it('goes out to a package that lacks the newest version, and waits while one is staged', () => {
    expect(decide('0.3.0', npm({ cli: { published: ['0.3.1'] }, sync: { published: ['0.3.0'] } }))).toMatchObject({ kind: 'release', version: '0.3.1' });
    expect(decide('0.3.0', npm({ cli: { published: ['0.3.0'], staged: ['0.3.1'] } }))).toMatchObject({ kind: 'wait' });
  });

  it('counts a change in the program, not in the README', () => {
    expect(differs(['README.md'])).toBe(false);
    expect(differs(['README.md', 'dist/main.js'])).toBe(true);
    expect(differs([])).toBe(false);
  });

  it('orders versions by their numbers and counts the next patch', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.3.0', '0.3.0')).toBe(0);
    expect(nextPatch('0.3.9')).toBe('0.3.10');
  });
});
