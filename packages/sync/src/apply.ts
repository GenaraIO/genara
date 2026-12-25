import { addToEdited } from '@genara-io/plugin-sdk';
import { applyChangeSet, unifiedDiff, type ChangeOp, type ChangeSet, type Conflict, type FileStore } from '@genara-io/engine';
import type { RenderPair } from './format-sync';

/** Delivered agent tasks belong to the user once written: never removed. */
export const KEPT_PREFIX = 'genara/tasks/';

/** `created` are the changed files that were not on disk before. */
export type ApplyDiffResult = { changed: string[]; created: string[]; deleted: string[]; conflicts: Conflict[]; drifted: string[] };

// A TypeScript source file, with or without JSX.
const TYPESCRIPT = /\.tsx?$/;

const pathsOf = (op: ChangeOp): string[] => (op.op === 'rename' ? [op.from, op.to] : [op.path]);

/**
 * Applies the server's edits to the files on disk. A conflicting file stays as it
 * is; a file whose hand edits lie outside the edited blocks keeps them and is reported as drifted. So does a TypeScript file
 * whose lines around an edit changed, as long as the edit only adds members to its classes or parameters to those
 * (`renders` holds both renders).
 */
export function applyDiff(store: FileStore, changeSet: ChangeSet, renders: ReadonlyMap<string, RenderPair> = new Map()): ApplyDiffResult {
  const ops = changeSet.ops.filter((op) => !(op.op === 'delete' && op.path.startsWith(KEPT_PREFIX)));
  const paths = new Set(ops.flatMap(pathsOf));
  const before = new Map<string, string>();
  for (const path of paths) {
    const content = store.read(path);
    if (content !== null) before.set(path, content);
  }

  const applied = applyChangeSet(before, { ops });
  const files = new Map(applied.files);
  const drifted = [...applied.drifted];
  const conflicts = applied.conflicts.filter(({ path }) => {
    const render = TYPESCRIPT.test(path) && ops.some((op) => op.op === 'edit' && op.path === path) ? renders.get(path) : undefined;
    const merged = render && before.has(path) ? addToEdited(before.get(path)!, render.before, render.after) : null;
    if (merged === null) return true;
    files.set(path, merged);
    drifted.push(path);
    return false;
  });
  const changed: string[] = [];
  const created: string[] = [];
  const deleted: string[] = [];
  for (const path of paths) {
    const next = files.get(path);
    if (next === undefined) {
      if (!before.has(path)) continue;
      store.remove(path);
      deleted.push(path);
    } else if (next !== before.get(path)) {
      store.write(path, next);
      changed.push(path);
      if (!before.has(path)) created.push(path);
    }
  }
  return { changed, created, deleted, conflicts, drifted };
}

const rejectOf = (op: ChangeOp): string => {
  switch (op.op) {
    case 'create':
      return op.content;
    case 'edit':
      return op.edits.map((edit) => unifiedDiff(op.path, edit.search, edit.replace)).join('');
    case 'delete':
      return `deleted upstream: ${op.path}\n`;
    case 'rename':
      return `renamed upstream: ${op.from} -> ${op.to}\n`;
  }
};

/** What did not apply, per conflicting path, as the text of its `.rej` file. */
export function rejects(changeSet: ChangeSet, conflicts: readonly Conflict[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const conflict of conflicts) {
    const op = changeSet.ops.find((candidate) => pathsOf(candidate).includes(conflict.path));
    if (op) result.set(conflict.path, rejectOf(op));
  }
  return result;
}

/**
 * The conflicts of this sync and every `.rej` file an earlier one left: a clash stays open until its `.rej` is gone,
 * so a second run never reports a clean folder over an unmerged edit.
 */
export function openConflicts(store: FileStore, fresh: readonly string[]): string[] {
  const left = store.list().filter((file) => file.endsWith('.rej')).map((file) => file.slice(0, -'.rej'.length));
  return [...new Set([...fresh, ...left])].sort();
}

/** Printed once after a sync with conflicts: what a `.rej` file is and how to finish it. */
export const CONFLICT_HINT = 'hint: each .rej file holds an edit that did not apply. Apply it by hand, then delete the .rej file.';
