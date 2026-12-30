import { unifiedDiff } from '@genara-io/engine';

/** What a sync changed in a file that was there before: how many lines came and went, and the diff itself. */
export type FileChange = { path: string; added: number; removed: number; diff: string };

/** The change of one file, or null when its text is the same. */
export function buildFileChange(path: string, before: string, after: string): FileChange | null {
  if (before === after) return null;
  const diff = unifiedDiff(path, before, after);
  const lines = diff.split('\n');
  // The names of the file stand before the first place, with --- and +++ in front like a changed line.
  const changed = lines.slice(lines.findIndex((line) => line.startsWith('@@')));
  const count = (sign: string): number => changed.filter((line) => line.startsWith(sign)).length;
  return { path, added: count('+'), removed: count('-'), diff };
}
