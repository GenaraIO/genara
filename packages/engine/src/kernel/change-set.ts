import { createTwoFilesPatch, diffLines } from 'diff';
import { sha256 } from '@genara-io/plugin-sdk';
import type { Workspace } from '@genara-io/plugin-sdk';

export type FileTree = ReadonlyMap<string, string>;

/** One exact replacement: `search` occurs exactly once in the file the ChangeSet was computed from. */
export type EditBlock = { search: string; replace: string };

export type ChangeOp =
  | { op: 'create'; path: string; content: string; expectedSha256?: string }
  | { op: 'delete'; path: string; expectedSha256: string }
  | { op: 'rename'; from: string; to: string; expectedSha256: string }
  | { op: 'edit'; path: string; expectedSha256: string; edits: EditBlock[] };

export type ChangeSet = { ops: ChangeOp[] };

export type ConflictReason =
  | 'exists'
  | 'missing'
  | 'modified'
  | 'search-not-found'
  | 'search-ambiguous'
  | 'edits-overlap';

export type Conflict = { path: string; reason: ConflictReason };

export type ApplyChangeSetResult = {
  files: Map<string, string>;
  /** Untouched by this run: the ChangeSet was not applied to these files at all. */
  conflicts: Conflict[];
  /** Applied, but the file differed from what the ChangeSet was computed against (a hand edit). */
  drifted: string[];
};

// A line with its terminator, or a last line without one.
const LINE = /[^\n]*\n|[^\n]+$/g;
const linesOf = (text: string): string[] => text.match(LINE) ?? [];

const isBinary = (text: string): boolean => text.includes('\u0000');

const occurrences = (text: string, search: string): number => {
  const first = text.indexOf(search);
  if (first === -1) return 0;
  return text.indexOf(search, first + 1) === -1 ? 1 : 2;
};

/** A changed run in line indices: old [start, end) became new [newStart, newEnd). */
type Region = { start: number; end: number; newStart: number; newEnd: number };

function changedRegions(before: string, after: string): Region[] {
  const regions: Region[] = [];
  let oldAt = 0;
  let newAt = 0;
  let open: Region | undefined;
  for (const part of diffLines(before, after)) {
    const count = linesOf(part.value).length;
    if (!part.added && !part.removed) {
      open = undefined;
      oldAt += count;
      newAt += count;
      continue;
    }
    if (!open) {
      open = { start: oldAt, end: oldAt, newStart: newAt, newEnd: newAt };
      regions.push(open);
    }
    if (part.removed) open.end = oldAt += count;
    else open.newEnd = newAt += count;
  }
  return regions;
}

/** Widen each region by unchanged lines until its old text is unique; regions that meet are merged. */
function uniqueBlocks(before: string, after: string): EditBlock[] {
  const oldLines = linesOf(before);
  const newLines = linesOf(after);
  const regions = changedRegions(before, after);
  const search = (region: Region) => oldLines.slice(region.start, region.end).join('');

  let index = 0;
  while (index < regions.length) {
    const region = regions[index]!;
    while (occurrences(before, search(region)) !== 1 && (region.start > 0 || region.end < oldLines.length)) {
      if (region.start > 0) {
        region.start -= 1;
        region.newStart -= 1;
      }
      if (region.end < oldLines.length) {
        region.end += 1;
        region.newEnd += 1;
      }
    }
    const previous = regions[index - 1];
    const next = regions[index + 1];
    if (previous && previous.end > region.start) {
      regions.splice(index - 1, 2, { ...previous, end: region.end, newEnd: region.newEnd });
      index -= 1;
    } else if (next && region.end > next.start) {
      regions.splice(index, 2, { ...region, end: next.end, newEnd: next.newEnd });
    } else {
      index += 1;
    }
  }

  return regions.map((region) => ({
    search: search(region),
    replace: newLines.slice(region.newStart, region.newEnd).join(''),
  }));
}

const kindOrder: Record<ChangeOp['op'], number> = { rename: 0, delete: 1, edit: 2, create: 3 };
const opPath = (op: ChangeOp): string => (op.op === 'rename' ? op.from : op.path);

/**
 * Old render → new render as exact search/replace blocks. Lines come from jsdiff's
 * `diffLines`; a block is widened by context until its search text occurs once in the old file.
 */
export function diffRenders(before: FileTree, after: FileTree): ChangeSet {
  const ops: ChangeOp[] = [];
  const created = [...after.keys()].filter((path) => !before.has(path));

  for (const [path, content] of before) {
    const next = after.get(path);
    if (next === undefined) {
      const target = created.find((candidate) => after.get(candidate) === content);
      if (target) {
        created.splice(created.indexOf(target), 1);
        ops.push({ op: 'rename', from: path, to: target, expectedSha256: sha256(content) });
      } else {
        ops.push({ op: 'delete', path, expectedSha256: sha256(content) });
      }
    } else if (next !== content) {
      ops.push(
        isBinary(content) || isBinary(next)
          ? { op: 'create', path, content: next, expectedSha256: sha256(content) }
          : { op: 'edit', path, expectedSha256: sha256(content), edits: uniqueBlocks(content, next) },
      );
    }
  }
  for (const path of created) ops.push({ op: 'create', path, content: after.get(path)! });

  ops.sort((a, b) => kindOrder[a.op] - kindOrder[b.op] || opPath(a).localeCompare(opPath(b)));
  return { ops };
}

/** A sync: the change between two renders plus the files a transition appends; those are only ever created. */
export function syncChangeSet(before: FileTree, after: FileTree, appended: FileTree): ChangeSet {
  const ops = [...diffRenders(before, after).ops];
  for (const [path, content] of appended) ops.push({ op: 'create', path, content });
  ops.sort((a, b) => kindOrder[a.op] - kindOrder[b.op] || opPath(a).localeCompare(opPath(b)));
  return { ops };
}

type Spliced = { content: string } | { reason: ConflictReason };

function spliceEdits(content: string, edits: EditBlock[]): Spliced {
  // An empty search only ever targets an empty file: anywhere else it would match everywhere.
  if (edits.length === 1 && edits[0]!.search === '' && content === '') return { content: edits[0]!.replace };

  const found: { at: number; edit: EditBlock }[] = [];
  for (const edit of edits) {
    const count = edit.search === '' ? 2 : occurrences(content, edit.search);
    if (count === 0) return { reason: 'search-not-found' };
    if (count > 1) return { reason: 'search-ambiguous' };
    found.push({ at: content.indexOf(edit.search), edit });
  }
  found.sort((a, b) => a.at - b.at);

  let result = '';
  let cursor = 0;
  for (const { at, edit } of found) {
    if (at < cursor) return { reason: 'edits-overlap' };
    result += content.slice(cursor, at) + edit.replace;
    cursor = at + edit.search.length;
  }
  return { content: result + content.slice(cursor) };
}

/**
 * The reference applier — what the dumb client and the git target do. A conflict leaves that file
 * untouched and is reported per file; nothing is ever overwritten silently.
 */
export function applyChangeSet(files: FileTree, changeSet: ChangeSet): ApplyChangeSetResult {
  const next = new Map(files);
  const conflicts: Conflict[] = [];
  const drifted: string[] = [];
  const driftedIf = (path: string, content: string, expected: string) => {
    if (sha256(content) !== expected) drifted.push(path);
  };

  for (const op of changeSet.ops) {
    if (op.op === 'create') {
      const existing = next.get(op.path);
      if (existing !== undefined && existing !== op.content) {
        if (op.expectedSha256 === undefined || sha256(existing) !== op.expectedSha256) {
          conflicts.push({ path: op.path, reason: 'exists' });
          continue;
        }
      }
      next.set(op.path, op.content);
    } else if (op.op === 'delete') {
      const existing = next.get(op.path);
      if (existing === undefined) continue;
      if (sha256(existing) !== op.expectedSha256) {
        conflicts.push({ path: op.path, reason: 'modified' });
        continue;
      }
      next.delete(op.path);
    } else if (op.op === 'rename') {
      const existing = next.get(op.from);
      if (existing === undefined) {
        conflicts.push({ path: op.from, reason: 'missing' });
        continue;
      }
      if (next.has(op.to)) {
        conflicts.push({ path: op.to, reason: 'exists' });
        continue;
      }
      driftedIf(op.to, existing, op.expectedSha256);
      next.delete(op.from);
      next.set(op.to, existing);
    } else {
      const existing = next.get(op.path);
      if (existing === undefined) {
        conflicts.push({ path: op.path, reason: 'missing' });
        continue;
      }
      const spliced = spliceEdits(existing, op.edits);
      if ('reason' in spliced) {
        conflicts.push({ path: op.path, reason: spliced.reason });
        continue;
      }
      driftedIf(op.path, existing, op.expectedSha256);
      next.set(op.path, spliced.content);
    }
  }

  return { files: next, conflicts, drifted };
}

/** The per-file fallback when blocks do not fit: a plain unified diff the server can send instead. */
export function unifiedDiff(path: string, before: string, after: string): string {
  return createTwoFilesPatch(`a/${path}`, `b/${path}`, before, after);
}

/**
 * A plugin's ChangeSet (e.g. what a model returned, KONZEPT §10) applied through its workspace, so the
 * ownedPaths check and the write report see every change. Conflicting files stay as they were.
 */
export async function applyChangeSetToWorkspace(workspace: Workspace, changeSet: ChangeSet): Promise<Conflict[]> {
  const paths = new Set(changeSet.ops.flatMap((op) => (op.op === 'rename' ? [op.from, op.to] : [op.path])));
  const before = new Map<string, string>();
  for (const path of paths) {
    const content = await workspace.read(path);
    if (content !== null) before.set(path, content);
  }
  const { files, conflicts } = applyChangeSet(before, changeSet);
  for (const path of paths) {
    const next = files.get(path);
    if (next === undefined) {
      if (before.has(path)) await workspace.delete(path);
    } else if (next !== before.get(path)) {
      await workspace.write(path, next);
    }
  }
  return conflicts;
}
