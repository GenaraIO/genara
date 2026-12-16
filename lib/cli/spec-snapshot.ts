import { SPEC_SNAPSHOT_PATH, type FileStore } from '@genara-io/plugin-sdk';

/** The spec of the last applied sync; absent before the first one. */
export const readSpecSnapshot = (store: FileStore): unknown => {
  const raw = store.read(SPEC_SNAPSHOT_PATH);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
};

/** Same bytes the render writes, so the next server-side edit of the file matches. */
export const writeSpecSnapshot = (store: FileStore, spec: unknown): void => {
  store.write(SPEC_SNAPSHOT_PATH, JSON.stringify(spec));
};
