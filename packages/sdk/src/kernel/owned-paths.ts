// Regex metacharacters other than "*", so a segment like "tsconfig.build.json" matches literally.
const META = /[.+?^${}()|[\]\\]/g;

// "*" matches any run of characters inside one segment, never a "/".
function segmentMatches(pattern: string, segment: string): boolean {
  return new RegExp(`^${pattern.replace(META, '\\$&').replace(/\*/g, '[^/]*')}$`).test(segment);
}

/** "*" stays inside one segment, "**" spans any number of segments (also none). */
export function matchesOwnedPath(pattern: string, path: string): boolean {
  const parts = path.split('/');
  let reachable = new Set([0]);
  for (const segment of pattern.split('/')) {
    const next = new Set<number>();
    for (const at of reachable) {
      if (segment === '**') for (let k = at; k <= parts.length; k++) next.add(k);
      else if (at < parts.length && segmentMatches(segment, parts[at]!)) next.add(at + 1);
    }
    reachable = next;
  }
  return reachable.has(parts.length);
}

/** The first path the plugin touched outside its declared ownedPaths, if any. */
export function strayPath(ownedPaths: string[], touched: string[]): string | undefined {
  return touched.find((path) => !ownedPaths.some((pattern) => matchesOwnedPath(pattern, path)));
}
