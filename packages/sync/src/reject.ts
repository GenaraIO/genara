import { linesOf, type ChangeOp, type FileStore, type MergeClash } from '@genara-io/engine';

export const REJECT_SUFFIX = '.rej';

/**
 * One place of a file where an edit by hand and a new render meet. `before` is what the file has there and `after` what
 * the render has, both with the unchanged lines around them; `line` is where `before` starts, counted from 1. `change`
 * is what the model changed there, as lines of a diff, when the old render is known.
 */
export type Place = { line: number; before: string[]; after: string[]; change: string[] };

/** What a `.rej` file asks: about places in the file, about a file the render took away or moved, or something else. */
export type Reject = { kind: 'places'; places: Place[] } | { kind: 'deleted' } | { kind: 'renamed'; to: string } | { kind: 'other' };

const CONTEXT = 3;

/** How many lines two lists share at their start and, behind that, at their end. */
function readShared(left: string[], right: string[]): { start: number; end: number } {
  const most = Math.min(left.length, right.length);
  let start = 0;
  while (start < most && left[start] === right[start]) start += 1;
  let end = 0;
  while (end < most - start && left[left.length - 1 - end] === right[right.length - 1 - end]) end += 1;
  return { start, end };
}

/** The clashes of a merge as places of the merged file. The lines around one never reach into the next. */
export function buildPlaces(content: string, clashes: MergeClash[]): Place[] {
  const lines = linesOf(content);
  const spans = clashes.map((clash) => {
    const shared = readShared(clash.mine, clash.theirs);
    return { clash, start: clash.start + shared.start, end: clash.start + clash.mine.length - shared.end, theirs: clash.theirs.slice(shared.start, clash.theirs.length - shared.end) };
  });
  return spans.map(({ clash, start, end, theirs }, index) => {
    const from = Math.max(start - CONTEXT, spans[index - 1]?.end ?? 0);
    const to = Math.min(end + CONTEXT, spans[index + 1]?.start ?? lines.length);
    const around = readShared(clash.base, clash.theirs);
    const change = [
      ...clash.base.slice(around.start, clash.base.length - around.end).map((line) => `-${line.trimEnd()}`),
      ...clash.theirs.slice(around.start, clash.theirs.length - around.end).map((line) => `+${line.trimEnd()}`),
    ];
    return { line: from + 1, before: lines.slice(from, to), after: [...lines.slice(from, start), ...theirs, ...lines.slice(end, to)], change };
  });
}

/** The places of edits whose old render is not known: each search text and what the render put there. */
export const buildEditPlaces = (op: ChangeOp & { op: 'edit' }): Place[] =>
  op.edits.map((edit) => ({ line: 1, before: linesOf(edit.search), after: linesOf(edit.replace), change: [] }));

const printLine = (sign: string, line: string): string => (line.endsWith('\n') ? `${sign}${line}` : `${sign}${line}\n\\ No newline at end of file\n`);

/** The lines of a place as a diff shows them: a blank in front of what stays, - for the file's own, + for the render's. */
export function printPlace({ before, after }: Place): string {
  const { start, end } = readShared(before, after);
  return [
    ...before.slice(0, start).map((line) => printLine(' ', line)),
    ...before.slice(start, before.length - end).map((line) => printLine('-', line)),
    ...after.slice(start, after.length - end).map((line) => printLine('+', line)),
    ...before.slice(before.length - end).map((line) => printLine(' ', line)),
  ].join('');
}

const range = (line: number, count: number): string => `${count === 0 ? Math.max(line - 1, 0) : line},${count}`;

/** The text of a `.rej` file: a patch from the file as it is to the render, one hunk per place, which git and patch read too. */
export function formatPlaces(path: string, places: Place[]): string {
  const head = `# ${places.length === 1 ? 'One place' : `${places.length} places`} where your edit and the new render meet. ${path} has your version (-); + is the render.\n# genara conflicts lists them, genara resolve ${path} finishes them with --take <n>, --theirs or --mine.\n`;
  let moved = 0;
  const hunks = places.map((place) => {
    const note = place.change.length > 0 ? `# The render changed here:\n${place.change.map((line) => `# ${line}\n`).join('')}` : '';
    const header = `@@ -${range(place.line, place.before.length)} +${range(place.line + moved, place.after.length)} @@\n`;
    moved += place.after.length - place.before.length;
    return `${note}--- a/${path}\n+++ b/${path}\n${header}${printPlace(place)}`;
  });
  return head + hunks.join('');
}

// The header of a hunk: @@ -12,3 +14,5 @@, a count left out is 1.
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
// A line of the note above a hunk: "# -old" or "# +new".
const NOTE = /^# ([-+].*)$/;

/** Reads the hunks of a `.rej` file, also of one that an earlier version wrote. */
export function parsePlaces(text: string): Place[] {
  const lines = linesOf(text);
  const places: Place[] = [];
  let change: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const header = HUNK.exec(lines[index]!);
    if (!header) {
      const note = NOTE.exec(lines[index]!.trimEnd());
      if (note) change.push(note[1]!);
      continue;
    }
    let [left, right] = [Number(header[2] ?? 1), Number(header[3] ?? 1)];
    const place: Place = { line: Number(header[1]) + (left === 0 ? 1 : 0), before: [], after: [], change };
    change = [];
    let last: string[][] = [];
    while (index + 1 < lines.length && (left > 0 || right > 0 || lines[index + 1]!.startsWith('\\'))) {
      const line = lines[(index += 1)]!;
      if (line.startsWith('\\')) {
        // "\ No newline at end of file" is about the line above it.
        for (const side of last) side.push(side.pop()!.replace(/\n$/, ''));
        continue;
      }
      last = line[0] === '-' ? [place.before] : line[0] === '+' ? [place.after] : [place.before, place.after];
      for (const side of last) side.push(line.slice(1));
      if (line[0] !== '+') left -= 1;
      if (line[0] !== '-') right -= 1;
    }
    places.push(place);
  }
  return places;
}

const DELETED = 'deleted upstream: ';
const RENAMED = 'renamed upstream: ';

export const formatDeleted = (path: string): string => `${DELETED}${path}\n`;
export const formatRenamed = (from: string, to: string): string => `${RENAMED}${from} -> ${to}\n`;

export function readReject(text: string): Reject {
  if (text.startsWith(DELETED)) return { kind: 'deleted' };
  if (text.startsWith(RENAMED)) return { kind: 'renamed', to: text.slice(text.indexOf(' -> ') + ' -> '.length).trim() };
  const places = parsePlaces(text);
  return places.length > 0 ? { kind: 'places', places } : { kind: 'other' };
}

/** Where a list of lines stands in the file, the one nearest to the line it is expected at; -1 when it does not. */
function findLines(lines: string[], wanted: string[], near: number): number {
  let best = -1;
  for (let at = 0; at + wanted.length <= lines.length; at += 1) {
    if (!wanted.every((line, offset) => lines[at + offset] === line)) continue;
    if (best === -1 || Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  return best;
}

type Located = { at: number; before: string[]; after: string[] };

/** Where a place stands in the file now; without the lines around it when those were edited, as long as it is there once. */
function locate(lines: string[], place: Place): Located | null {
  const at = findLines(lines, place.before, place.line - 1);
  if (place.before.length === 0) return lines.length === 0 ? { at: 0, before: [], after: place.after } : null;
  if (at !== -1) return { at, before: place.before, after: place.after };
  const { start, end } = readShared(place.before, place.after);
  const before = place.before.slice(start, place.before.length - end);
  if (before.length === 0) return null;
  const first = findLines(lines, before, 0);
  return first === -1 || first !== findLines(lines, before, lines.length) ? null : { at: first, before, after: place.after.slice(start, place.after.length - end) };
}

/** A place that is still open, with its number in the file. `fits` is false when the file has changed there since. */
export type OpenPlace = Place & { number: number; fits: boolean };

export type OpenConflict = { file: string } & ({ kind: 'places'; places: OpenPlace[] } | Exclude<Reject, { kind: 'places' }>);

/** The files with a `.rej` beside them, each with what is still to decide. */
export function listConflicts(store: FileStore): OpenConflict[] {
  return store
    .list()
    .filter((path) => path.endsWith(REJECT_SUFFIX))
    .sort()
    .map((path) => {
      const file = path.slice(0, -REJECT_SUFFIX.length);
      const reject = readReject(store.read(path) ?? '');
      if (reject.kind !== 'places') return { file, ...reject };
      const lines = linesOf(store.read(file) ?? '');
      return { file, kind: 'places', places: reject.places.map((place, index) => ({ ...place, number: index + 1, fits: locate(lines, place) !== null })) };
    });
}

export type Decision = {
  /** The numbers of the places to take from the render, or all that are left. */
  take: number[] | 'all';
  /** Keep the file's own version of everything that is not taken; without it the rest stays open. */
  keepRest: boolean;
};

/** `misfits` are the places that could not be taken: then nothing was written. */
export type Resolution = { file: string; taken: number; left: number; deleted: boolean; misfits: number[] };

/** Takes places of a file from the render, or keeps the file as it is; the `.rej` goes when nothing is open. */
export function resolvePlaces(store: FileStore, file: string, places: Place[], { take, keepRest }: Decision): Resolution {
  const numbers = new Set(take === 'all' ? places.map((_, index) => index + 1) : take);
  const lines = linesOf(store.read(file) ?? '');
  const taken = places.flatMap((place, index) => (numbers.has(index + 1) ? [{ number: index + 1, place, found: locate(lines, place) }] : []));
  const misfits = taken.filter(({ found }) => found === null).map(({ number }) => number);
  if (misfits.length > 0) return { file, taken: 0, left: places.length, deleted: false, misfits };

  // From the bottom up, so that every place is where it was found.
  const found = taken.map((each) => each.found!).sort((left, right) => right.at - left.at);
  for (const { at, before, after } of found) lines.splice(at, before.length, ...after);
  if (found.length > 0) store.write(file, lines.join(''));

  const rest = keepRest ? [] : places.filter((_, index) => !numbers.has(index + 1));
  const moved = rest.map((place) => ({ ...place, line: found.reduce((line, { at, before, after }) => (at < place.line - 1 ? line + after.length - before.length : line), place.line) }));
  if (moved.length > 0) store.write(`${file}${REJECT_SUFFIX}`, formatPlaces(file, moved));
  else store.remove(`${file}${REJECT_SUFFIX}`);
  return { file, taken: found.length, left: moved.length, deleted: false, misfits: [] };
}

/** The places an earlier sync left open and the new ones: an old one inside a new one goes, whose render has it too. */
export function joinPlaces(content: string, earlier: Place[], fresh: Place[]): Place[] {
  const lines = linesOf(content);
  const readSpan = (place: Place): { start: number; end: number } | null => {
    const found = locate(lines, place);
    if (!found) return null;
    const { start, end } = readShared(found.before, found.after);
    return { start: found.at + start, end: found.at + found.before.length - end };
  };
  const spans = fresh.map(readSpan);
  const isCovered = (place: Place): boolean => {
    const span = readSpan(place);
    return span !== null && spans.some((other) => other !== null && other.start <= span.start && span.end <= other.end);
  };
  return [...earlier.filter((place) => !isCovered(place)), ...fresh].sort((left, right) => left.line - right.line);
}
