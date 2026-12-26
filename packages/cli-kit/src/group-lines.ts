import path from 'node:path';

/** Up to this many entries get a line each; more share one per folder or kind. */
export const SINGLE_LINES = 10;

/** A folder names up to this many of its files, beyond that it says how many there are. */
export const NAMED_FILES = 20;

/** Groups entries by a key, in the order the keys first appear. */
export function groupBy<T>(entries: T[], keyOf: (entry: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) groups.set(keyOf(entry), [...(groups.get(keyOf(entry)) ?? []), entry]);
  return groups;
}

/** File paths as lines: one per file, or for a long list one per folder, `src/dto/: a.ts, b.ts` or `src/dto/: 217 files`. */
export function formatPaths(paths: string[]): string[] {
  if (paths.length <= SINGLE_LINES) return paths;
  return [...groupBy(paths, (file) => path.posix.dirname(file))].map(([folder, files]) =>
    files.length === 1 ? files[0]! : `${folder === '.' ? '' : `${folder}/: `}${files.length > NAMED_FILES ? `${files.length} files` : files.map((file) => path.posix.basename(file)).join(', ')}`,
  );
}
