import { sha256 } from '../util/hash.js';
import type { FileStore } from './file-store.js';

/** One hash over the whole tree; equal trees hash equal regardless of write order. */
export function treeFingerprint(store: FileStore): string {
  const lines = store
    .list()
    .sort()
    .map((path) => `${path}\u0000${sha256(store.read(path) ?? '')}`);
  return sha256(lines.join('\n'));
}
