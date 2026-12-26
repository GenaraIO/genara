import { unifiedDiff, type FileStore } from '@genara-io/engine';
import { STATE_DIR } from './disk-store';
import { REJECT_SUFFIX } from './reject';

/** What a dry run says about one file: a unified diff, or for a clash the text its `.rej` would have. */
export type FileDiff = { path: string; clash: boolean; diff: string };

/** A FileStore for a dry run: it reads from the one below and keeps every write in memory. */
export class OverlayStore implements FileStore {
  private readonly written = new Map<string, string | null>();

  constructor(private readonly below: FileStore) {}

  read(relative: string): string | null {
    return this.written.has(relative) ? (this.written.get(relative) ?? null) : this.below.read(relative);
  }

  write(relative: string, content: string): void {
    this.written.set(relative, content);
  }

  remove(relative: string): void {
    this.written.set(relative, null);
  }

  list(): string[] {
    return [...new Set([...this.below.list(), ...this.written.keys()])].filter((file) => this.written.get(file) !== null).sort();
  }

  /** The files that would change and the clashes that would open; created and deleted files have no diff. */
  listDiffs(): FileDiff[] {
    return [...this.written].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([path, after]): FileDiff[] => {
      if (after === null || path.startsWith(`${STATE_DIR}/`)) return [];
      if (path.endsWith(REJECT_SUFFIX)) return [{ path: path.slice(0, -REJECT_SUFFIX.length), clash: true, diff: after }];
      const before = this.below.read(path);
      return before === null || before === after ? [] : [{ path, clash: false, diff: unifiedDiff(path, before, after) }];
    });
  }
}
