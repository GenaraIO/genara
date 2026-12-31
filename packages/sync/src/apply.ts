import { addToEdited, sha256 } from '@genara-io/plugin-sdk';
import { applyChangeSet, changedRegions, linesOf, mergeLines, type ChangeOp, type ChangeSet, type Conflict, type FileStore } from '@genara-io/engine';
import { fillAnswers } from './fill-answers';
import { fitLines } from './fit-lines';
import type { RenderPair } from './format-sync';
import { buildEditPlaces, buildPlaces, formatDeleted, formatPlaces, formatRenamed, REJECT_SUFFIX, type Place } from './reject';

/** Delivered agent tasks belong to the user once written: never removed. */
export const KEPT_PREFIX = 'genara/tasks/';

/** `created` are the changed files that were not on disk before; `places` says where a conflicting file and the render meet. */
export type ApplyDiffResult = { changed: string[]; created: string[]; deleted: string[]; conflicts: Conflict[]; drifted: string[]; places: Map<string, Place[]> };

// A TypeScript source file, with or without JSX.
const TYPESCRIPT = /\.tsx?$/;

const pathsOf = (op: ChangeOp): string[] => (op.op === 'rename' ? [op.from, op.to] : [op.path]);

/** Where a file differs from the one the render wants to create there. */
function buildCreatePlaces(own: string, content: string): Place[] {
  const [mine, theirs] = [linesOf(own), linesOf(content)];
  const clashes = changedRegions(own, content).map((region) => {
    const rendered = theirs.slice(region.newStart, region.newEnd);
    // The render as its own base: it changed nothing, the file is new to it.
    return { start: region.start, base: rendered, mine: mine.slice(region.start, region.end), theirs: rendered };
  });
  return buildPlaces(own, clashes);
}

/** Whether the edits of a render, which are whole lines, stand in the file as whole lines: `two` is also found in `// two`. */
const fitsLines = (own: string, op: ChangeOp & { op: 'edit' }): boolean =>
  op.edits.every(({ search }) => {
    const at = own.indexOf(search);
    return at <= 0 || own[at - 1] === '\n';
  });

type Merged = { content: string; places: Place[] };

/** What becomes of a file an op did not fit: the edits by hand and the new render as far as they go together; null for all or nothing. */
function mergeFile(op: ChangeOp, own: string | undefined, render: RenderPair | undefined): Merged | null {
  if (op.op === 'create' && own !== undefined && !own.includes('\0') && !op.content.includes('\0')) return { content: own, places: buildCreatePlaces(own, op.content) };
  if (op.op !== 'edit' || !render || own === undefined) return null;
  const { base, mine } = fitLines(render.before, own, render.after);
  const grown = TYPESCRIPT.test(op.path) ? addToEdited(mine, base, render.after) : null;
  if (grown !== null) return { content: grown, places: [] };
  const { content, clashes } = mergeLines(base, mine, render.after);
  return { content, places: buildPlaces(content, clashes) };
}

/**
 * Applies the server's edits to the files on disk. A file whose hand edits lie outside the edited blocks keeps them and is
 * reported as drifted. Where the text around an edit changed (`renders` holds both renders), each changed line that is still
 * there is taken on its own, then a TypeScript file gets new members and parameters of its classes, and any file whatever
 * the hand edits did not touch. What is left are the conflicts: there the file keeps its own version, and `places` holds
 * the render's.
 */
export function applyDiff(store: FileStore, changeSet: ChangeSet, renders: ReadonlyMap<string, RenderPair> = new Map()): ApplyDiffResult {
  const ops = changeSet.ops.filter((op) => !(op.op === 'delete' && op.path.startsWith(KEPT_PREFIX)));
  const paths = new Set(ops.flatMap(pathsOf));
  const before = new Map<string, string>();
  for (const path of paths) {
    const content = store.read(path);
    if (content !== null) before.set(path, content);
  }

  // With both renders at hand an edited file takes the change line by line; the blocks are for what that leaves open.
  const fitted = new Map<string, string>();
  const answered = new Map<string, ReturnType<typeof fillAnswers>>();
  for (const op of ops) {
    if (op.op !== 'edit') continue;
    const [given, old] = [before.get(op.path), renders.get(op.path)];
    if (given === undefined || old === undefined || sha256(given) === op.expectedSha256) continue;
    const filled = op.path.endsWith('.java') ? fillAnswers(old, given) : { render: old, own: given };
    if (filled.render.before !== old.before) answered.set(op.path, filled);
    const { base, mine } = fitLines(filled.render.before, filled.own, filled.render.after);
    if (base === filled.render.after) fitted.set(op.path, mine);
  }
  const misplaced = new Set(ops.flatMap((op) => (op.op === 'edit' && before.has(op.path) && !fitted.has(op.path) && (answered.has(op.path) || !fitsLines(before.get(op.path)!, op)) ? [op.path] : [])));
  const applied = applyChangeSet(before, { ops: ops.filter((op) => op.op !== 'edit' || (!misplaced.has(op.path) && !fitted.has(op.path))) });
  const files = new Map(applied.files);
  const drifted = [...applied.drifted];
  for (const [path, content] of fitted) {
    files.set(path, content);
    if (content !== before.get(path)) drifted.push(path);
  }
  const places = new Map<string, Place[]>();
  const unfit: Conflict[] = [...applied.conflicts, ...[...misplaced].map((path): Conflict => ({ path, reason: 'search-not-found' }))];
  const conflicts = unfit.filter(({ path }) => {
    const op = ops.find((each) => pathsOf(each).includes(path))!;
    const merged = mergeFile(op, answered.get(path)?.own ?? before.get(path), answered.get(path)?.render ?? renders.get(path));
    if (merged === null) return true;
    if (merged.content !== before.get(path)) {
      files.set(path, merged.content);
      drifted.push(path);
    }
    if (merged.places.length > 0) places.set(path, merged.places);
    return merged.places.length > 0;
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
  return { changed, created, deleted, conflicts, drifted, places };
}

const rejectOf = (op: ChangeOp): string => {
  switch (op.op) {
    case 'create':
      return op.content;
    case 'edit':
      return formatPlaces(op.path, buildEditPlaces(op));
    case 'delete':
      return formatDeleted(op.path);
    case 'rename':
      return formatRenamed(op.from, op.to);
  }
};

/** What did not apply, per conflicting path, as the text of its `.rej` file: for a file with no `places` of its own. */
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
  const left = store.list().filter((file) => file.endsWith(REJECT_SUFFIX)).map((file) => file.slice(0, -REJECT_SUFFIX.length));
  return [...new Set([...fresh, ...left])].sort();
}

/** Printed once after a sync with conflicts: how to see and finish them. */
export const CONFLICT_HINT = 'hint: these files keep your version where it and the render differ. `genara conflicts` shows each place, `genara resolve <file> --take <n>`, `--theirs` or `--mine` finishes it.';
