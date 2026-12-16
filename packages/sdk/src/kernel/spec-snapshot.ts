import type { ProjectSpecification } from '@genara-io/sdk-spec';
import type { FileStore } from './file-store.js';

/** Every render carries the spec it was made from: the next sync sends it back as the old side. */
export const SPEC_SNAPSHOT_PATH = '.genara/spec.json';

export function writeSpecSnapshot(store: FileStore, specData: ProjectSpecification): void {
  store.write(SPEC_SNAPSHOT_PATH, JSON.stringify(specData));
}
