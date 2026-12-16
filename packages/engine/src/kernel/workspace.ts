import type { JsonObject, JsonValue, PluginWriteReport, Workspace } from '@genara-io/plugin-sdk';
import type { FileStore } from './file-store.js';

/** Virtual-path guard: the store has no real cwd, so the check is purely lexical. */
export function normalizePath(path: string): string {
  const unified = path.replace(/\\/g, '/').replace(/^\.\//, '');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) {
    throw new Error(`Path must be relative: ${path}`);
  }
  const segments = unified.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (segments.some((segment) => segment === '..')) {
    throw new Error(`Path must not traverse upwards: ${path}`);
  }
  if (segments.length === 0) throw new Error('Path must not be empty');
  return segments.join('/');
}

/** The paths at or below `prefix` (all of them for ""), sorted. */
export const listUnder = (paths: string[], prefix: string): string[] =>
  paths.filter((path) => !prefix || path === prefix || path.startsWith(`${prefix}/`)).sort();

const isPlainObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Objects merge key by key; arrays and scalars from the patch replace what is there.
function deepMerge(base: JsonObject, patch: JsonObject): JsonObject {
  const result: JsonObject = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const existing = result[key];
    result[key] = isPlainObject(existing) && isPlainObject(value) ? deepMerge(existing, value) : value;
  }
  return result;
}

/**
 * The Workspace handed to a plugin: every mutation is recorded against the plugin, so ownedPaths
 * can be derived instead of declared. Created vs modified is judged against the tree as it stood
 * when THIS plugin started.
 */
export class RecordingWorkspace implements Workspace {
  readonly root: string;
  private readonly store: FileStore;
  private readonly baseline: Set<string>;
  private readonly created = new Set<string>();
  private readonly modified = new Set<string>();
  private readonly deleted = new Set<string>();

  constructor(store: FileStore, root = '') {
    this.store = store;
    this.root = root;
    this.baseline = new Set(store.list());
  }

  async read(path: string): Promise<string | null> {
    const normalized = normalizePath(path);
    return this.store.read(normalized);
  }

  async write(path: string, content: string): Promise<void> {
    const normalized = normalizePath(path);
    if (this.baseline.has(normalized) || this.deleted.has(normalized)) this.modified.add(normalized);
    else this.created.add(normalized);
    this.deleted.delete(normalized);
    this.store.write(normalized, content);
  }

  async delete(path: string): Promise<void> {
    const normalized = normalizePath(path);
    if (this.store.read(normalized) === null) return;
    this.store.remove(normalized);
    this.created.delete(normalized);
    this.modified.delete(normalized);
    this.deleted.add(normalized);
  }

  async list(prefix?: string): Promise<string[]> {
    const normalized = prefix ? normalizePath(prefix) : '';
    return listUnder(this.store.list(), normalized);
  }

  async exists(path: string): Promise<boolean> {
    const normalized = normalizePath(path);
    return this.store.read(normalized) !== null;
  }

  async mergeJson(path: string, patch: JsonObject): Promise<void> {
    const normalized = normalizePath(path);
    const raw = this.store.read(normalized);
    let base: JsonObject = {};
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error(`${normalized}: mergeJson target is not a JSON object`);
      }
      base = parsed as JsonObject;
    }
    await this.write(normalized, `${JSON.stringify(deepMerge(base, patch), null, 2)}\n`);
  }

  report(): PluginWriteReport {
    return {
      created: [...this.created].sort(),
      modified: [...this.modified].sort(),
      deleted: [...this.deleted].sort(),
    };
  }
}
