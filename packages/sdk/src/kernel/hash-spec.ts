import { sha256 } from '../util/hash.js';

/** A short, stable fingerprint of a JSON-serialisable value — e.g. to tell callers a spec moved. */
export const hashSpec = (value: unknown): string => sha256(JSON.stringify(value)).slice(0, 16);
