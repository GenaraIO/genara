import { describe, expect, it } from 'bun:test';

import {
  bumpKind,
  type BumpKind,
  compareVersions,
  isValidRange,
  parseVersion,
  satisfies,
} from '../src/semver.js';

// Enough for a compatibility field, not a library -- which is exactly why it needs a table:
// the forms it accepts ARE the contract a plugin author writes against.
describe('parseVersion', () => {
  it('reads the three numbers and trims', () => {
    expect(parseVersion(' 5.2.1 ')).toEqual({ major: 5, minor: 2, patch: 1 });
  });

  it.each(['5.2', '5', 'v5.2.1', '5.2.1-rc.1', '', 'x.y.z'])('refuses %p', (value) => {
    expect(parseVersion(value)).toBeNull();
  });
});

describe('compareVersions', () => {
  const v = (s: string) => parseVersion(s)!;

  it('orders by major, then minor, then patch', () => {
    expect(compareVersions(v('6.0.0'), v('5.9.9'))).toBeGreaterThan(0);
    expect(compareVersions(v('5.2.0'), v('5.10.0'))).toBeLessThan(0);
    expect(compareVersions(v('5.2.1'), v('5.2.1'))).toBe(0);
  });
});

describe('bumpKind', () => {
  const v = (s: string) => parseVersion(s)!;

  it.each([
    ['5.0.0', '6.0.0', 'major'],
    ['5.1.0', '5.2.0', 'minor'],
    ['5.1.1', '5.1.2', 'patch'],
    ['5.1.1', '5.1.1', 'none'],
    // A lower major is still a MAJOR change: the kind names the field that moved, not the
    // direction. A caller that treats it as "no break" would be wrong.
    ['6.0.0', '5.0.0', 'major'],
  ] as [string, string, BumpKind][])('%s -> %s is %s', (from, to, expected) => {
    expect(bumpKind(v(from), v(to))).toBe(expected);
  });
});

describe('satisfies', () => {
  it.each([
    // caret: same major, not older
    ['5.2.0', '^5.2.0', true],
    ['5.9.9', '^5.2.0', true],
    ['5.1.9', '^5.2.0', false],
    ['6.0.0', '^5.2.0', false],
    // tilde: same major AND minor
    ['5.2.9', '~5.2.0', true],
    ['5.3.0', '~5.2.0', false],
    // comparators
    ['5.2.0', '>=5.0.0', true],
    ['4.9.9', '>=5.0.0', false],
    ['5.0.0', '<6', true],
    ['6.0.0', '<6', false],
    ['5.0.0', '>4', true],
    ['5.0.0', '<=5.0.0', true],
    // several parts must ALL hold
    ['5.4.0', '>=5 <6', true],
    ['6.0.1', '>=5 <6', false],
    // x-ranges and the wildcard
    ['5.2.7', '5.2.x', true],
    ['5.3.0', '5.2.x', false],
    ['9.9.9', '*', true],
    // plain equality
    ['5.2.1', '5.2.1', true],
    ['5.2.2', '5.2.1', false],
  ])('%s against %p is %p', (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  // node-semver does this, and since 2026-09-11 so do we: an incomplete version is an X-range, and the wildcard is optional.
  // `5.x` and a bare `5` both mean any 5.*. `5.2.x` means any 5.2.*.
  // Before that, EVERY `.x` form also compared the minor number. So `5.x` acted like `5.0.x` and rejected 5.2.7.
  // That is the opposite of what an author expects.
  it.each([
    ['5.x', '5.0.0', true],
    ['5.x', '5.2.7', true],
    ['5.x', '5.99.99', true],
    ['5.x', '6.0.0', false],
    ['5.x', '4.9.9', false],
    // Same without the wildcard.
    ['5', '5.2.7', true],
    ['5', '6.0.0', false],
    // Two written numbers also bind the minor.
    ['5.2.x', '5.2.7', true],
    ['5.2.x', '5.3.0', false],
    ['5.2', '5.2.7', true],
    ['5.2', '5.3.0', false],
    // Three numbers are exact.
    ['5.2.7', '5.2.7', true],
    ['5.2.7', '5.2.8', false],
  ])('%p matches %p: %p', (range, version, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  // An empty range is no restriction; an unparseable version can satisfy nothing.
  it('accepts everything for an empty range and nothing for a bad version', () => {
    expect(satisfies('5.2.0', '   ')).toBe(true);
    expect(satisfies('not-a-version', '^5.0.0')).toBe(false);
  });

  it('refuses a comparator whose version does not parse', () => {
    expect(satisfies('5.2.0', '^abc')).toBe(false);
    expect(satisfies('5.2.0', '~abc')).toBe(false);
    expect(satisfies('5.2.0', '>=abc')).toBe(false);
  });
});

describe('isValidRange', () => {
  it.each(['*', '^5.2.0', '~5.2.0', '>=5 <6', '5.x', '5.2.x', '5.2.1', '=5.2.1'])(
    'accepts %p',
    (range) => {
      expect(isValidRange(range)).toBe(true);
    },
  );

  // An empty range is NOT a valid one to write down, even though satisfies() lets everything
  // through: a field left blank is a mistake, not "any version".
  it.each(['', '   ', '^abc', '>=x.y'])('refuses %p', (range) => {
    expect(isValidRange(range)).toBe(false);
  });
});
