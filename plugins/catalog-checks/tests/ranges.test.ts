import { describe, expect, test } from 'bun:test';
import { satisfies } from '@genara-io/plugin-sdk';
import { listPluginIds, readManifest } from './catalog';

// The kernel (validateStack) refuses a stack where a plugin's dependency or extends range does not hold for the
// version it sits next to. A bump of one plugin must not leave a range of another one behind.
const manifests = new Map(listPluginIds().map(readManifest).map((manifest) => [manifest.id, manifest]));

const ranges = [...manifests.values()].flatMap((manifest) =>
  (['dependencies', 'extends'] as const).flatMap((key) =>
    Object.entries(manifest[key])
      .filter(([target]) => manifests.has(target))
      .map(([target, range]) => ({ owner: manifest.id, key, target, range, version: manifests.get(target)!.version })),
  ),
);

// npm reads ^0.x.y as "keep the minor" and ^0.0.z as "keep the patch"; the kernel is looser, tools that read the range strictly are not.
const holdsForNpm = (version: string, range: string): boolean => {
  const [a, b, c] = version.split('.').map(Number) as [number, number, number];
  const [x, y, z] = range.slice(1).split('.').map(Number) as [number, number, number];
  if (a < x || (a === x && (b < y || (b === y && c < z)))) return false;
  if (x > 0) return a === x;
  if (y > 0) return a === 0 && b === y;
  return a === 0 && b === 0 && c === z;
};

describe('plugin ranges hold for the versions in the catalog', () => {
  test('the catalog has ranges to check', () => {
    expect(ranges.length).toBeGreaterThan(0);
  });

  test.each(ranges.map((entry) => [`${entry.owner} ${entry.key} ${entry.target} ${entry.range}`, entry] as const))(
    '%s',
    (_name, entry) => {
      expect(satisfies(entry.version, entry.range)).toBe(true);
      if (entry.range.startsWith('^')) expect(holdsForNpm(entry.version, entry.range)).toBe(true);
    },
  );
});
