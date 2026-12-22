import type { FileStore } from './file-store.js';

/** Every render carries the spec it was made from: the next sync sends it back as the old side. */
export const SPEC_SNAPSHOT_PATH = '.genara/spec.json';

/** Same bytes the render writes, so the next server-side edit of the file matches. */
export function writeSpecSnapshot(store: FileStore, specData: unknown): void {
  store.write(SPEC_SNAPSHOT_PATH, JSON.stringify(specData));
}

/** The spec of the last applied sync; absent before the first one or when the file does not parse. */
export function readSpecSnapshot(store: FileStore): unknown {
  const raw = store.read(SPEC_SNAPSHOT_PATH);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
