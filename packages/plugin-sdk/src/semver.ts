export type Version = { major: number; minor: number; patch: number };

const PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseVersion(value: string): Version | null {
  const match = PATTERN.exec(value.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function compareVersions(left: Version, right: Version): number {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
}

export type BumpKind = 'major' | 'minor' | 'patch' | 'none';

export function bumpKind(from: Version, to: Version): BumpKind {
  if (to.major !== from.major) return 'major';
  if (to.minor !== from.minor) return 'minor';
  if (to.patch !== from.patch) return 'patch';
  return 'none';
}

/** `>=5 <6`, `^5.2.0`, `5.x` and plain `5.2.0`. Enough for a compatibility field, not a library. */
export function satisfies(version: string, range: string): boolean {
  const target = parseVersion(version);
  if (!target) return false;

  const parts = range.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return true;

  return parts.every((part) => satisfiesOne(target, part));
}

function satisfiesOne(target: Version, part: string): boolean {
  if (part === '*') return true;

  if (part.startsWith('^')) {
    const base = parseVersion(part.slice(1));
    if (!base) return false;
    return target.major === base.major && compareVersions(target, base) >= 0;
  }

  if (part.startsWith('~')) {
    const base = parseVersion(part.slice(1));
    if (!base) return false;
    return (
      target.major === base.major && target.minor === base.minor && compareVersions(target, base) >= 0
    );
  }

  const operator = /^(>=|<=|>|<|=)?(.+)$/.exec(part);
  if (!operator) return false;

  const [, symbol = '=', rest = ''] = operator;
  const loose = rest.replace(/\.x$/i, '.0');
  const base = parseVersion(loose.includes('.') ? padVersion(loose) : `${loose}.0.0`);
  if (!base) return false;

  // How many numbers the AUTHOR wrote, before any padding. node-semver: "A partial version
  // range is treated as an X-Range, so the special character is in fact optional" — `5.x` and
  // a bare `5` both mean every 5.*, `5.2.x` means every 5.2.*
  // (github.com/npm/node-semver, gelesen 2026-09-11).
  const written = rest.replace(/\.x$/i, '').split('.').filter(Boolean).length;

  const order = compareVersions(target, base);

  switch (symbol) {
    case '>=':
      return order >= 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    case '<':
      // `<6` means "below 6.0.0", which a plain compare against 6.0.0 already gives.
      return order < 0;
    default:
      // Without an operator the written prefix decides how wide the range is. Until 2026-09-11
      // this compared major AND minor for every `.x` form, so a bare `5.x` behaved like `5.0.x`
      // and rejected 5.2.7 — the opposite of what every author expects.
      if (written >= 3) return order === 0;
      if (written === 2) return target.major === base.major && target.minor === base.minor;
      return target.major === base.major;
  }
}

const padVersion = (value: string): string => {
  const parts = value.split('.');
  while (parts.length < 3) parts.push('0');
  return parts.slice(0, 3).join('.');
};

/** A range is valid when every part is one of the forms `satisfies` understands. */
export function isValidRange(range: string): boolean {
  const parts = range.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;

  return parts.every((part) => {
    if (part === '*') return true;
    if (part.startsWith('^') || part.startsWith('~')) return parseVersion(part.slice(1)) !== null;

    const operator = /^(>=|<=|>|<|=)?(.+)$/.exec(part);
    if (!operator) return false;
    const rest = (operator[2] ?? '').replace(/\.x$/i, '.0');
    return parseVersion(rest.includes('.') ? padVersion(rest) : `${rest}.0.0`) !== null;
  });
}
