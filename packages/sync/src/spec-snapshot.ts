import { SPEC_SNAPSHOT_PATH, type FileStore } from '@genara-io/engine';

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

/** Same bytes the render writes, so the next server-side edit of the file matches. */
export function writeSpecSnapshot(store: FileStore, spec: unknown): void {
  store.write(SPEC_SNAPSHOT_PATH, JSON.stringify(spec));
}
