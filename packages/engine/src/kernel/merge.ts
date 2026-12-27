import { diffArrays, diffLines } from 'diff';

// A line with its terminator, or a last line without one.
const LINE = /[^\n]*\n|[^\n]+$/g;
export const linesOf = (text: string): string[] => text.match(LINE) ?? [];

/** A changed run in line indices: old [start, end) became new [newStart, newEnd). */
export type Region = { start: number; end: number; newStart: number; newEnd: number };

export function changedRegions(before: string, after: string): Region[] {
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

/** One place where both sides changed the same lines: `start` is the line of the merged file its `mine` begins at. */
export type MergeClash = { start: number; base: string[]; mine: string[]; theirs: string[] };

export type MergeResult = { content: string; clashes: MergeClash[] };

/** A run that replaces lines by as many others is one change per line, so an edit of one of them leaves the rest alone. */
const splitByLine = (region: Region): Region[] => {
  const count = region.end - region.start;
  if (count < 2 || count !== region.newEnd - region.newStart) return [region];
  return Array.from({ length: count }, (_, at) => ({ start: region.start + at, end: region.start + at + 1, newStart: region.newStart + at, newEnd: region.newStart + at + 1 }));
};

/** What a side made of the base lines [start, end), which hold all of the regions and no other change of that side. */
function readSide(lines: string[], regions: Region[], shift: number, start: number, end: number): string[] {
  const first = regions[0];
  const last = regions.at(-1);
  if (!first || !last) return lines.slice(start + shift, end + shift);
  return lines.slice(first.newStart - (first.start - start), last.newEnd + (end - last.end));
}

/** Whether two changes meet: they share a line, one inserts inside the other, or both insert at one place. Side by side they do not. */
function meets(left: { start: number; end: number }, right: { start: number; end: number }): boolean {
  if (left.start === left.end && right.start === right.end) return left.start === right.start;
  if (left.start === left.end) return right.start < left.start && left.start < right.end;
  if (right.start === right.end) return left.start < right.start && right.start < left.end;
  return Math.max(left.start, right.start) < Math.min(left.end, right.end);
}

// A word, or one other character that is no space.
const TOKEN = /[\p{L}\p{N}_$]+|[^\p{L}\p{N}_$\s]/gu;

/** The words of a text and the space in front of each; one more gap stands behind the last word. */
function readWords(text: string): { words: string[]; gaps: string[] } {
  const words: string[] = [];
  const gaps: string[] = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    gaps.push(text.slice(at, match.index));
    words.push(match[0]);
    at = match.index + match[0].length;
  }
  return { words, gaps: [...gaps, text.slice(at)] };
}

const isSame = (left: string[], right: string[]): boolean => left.length === right.length && left.every((word, index) => word === right[index]);

/**
 * The render over lines whose edit by hand only moved spaces and line breaks: its words, with the space of the edit
 * wherever the two words around it are still neighbours. Null when either side is not that simple.
 */
function mergeSpace(base: string, mine: string, theirs: string): string | null {
  const [old, own, next] = [readWords(base), readWords(mine), readWords(theirs)];
  if (!isSame(old.words, own.words)) return null;
  // The render changed no word either: what stands there is the choice of the person.
  if (isSame(old.words, next.words)) return mine;
  if (old.words.length === 0) return mine + theirs;
  const gaps = [...next.gaps];
  const isMoved = (gap: number): boolean => own.gaps[gap] !== old.gaps[gap];
  let oldAt = 0;
  let newAt = 0;
  for (const part of diffArrays(old.words, next.words)) {
    const count = part.value.length;
    if (!part.added && !part.removed) {
      for (let index = 1; index < count; index += 1) if (isMoved(oldAt + index)) gaps[newAt + index] = own.gaps[oldAt + index]!;
    }
    if (!part.added) oldAt += count;
    if (!part.removed) newAt += count;
  }
  // The empty lines set in front of the place and behind it, unless the render took the place away.
  if (next.words.length > 0) {
    if (isMoved(0)) gaps[0] = own.gaps[0]!;
    if (isMoved(old.words.length)) gaps[next.words.length] = own.gaps[old.words.length]!;
  }
  return next.words.map((word, index) => gaps[index]! + word).join('') + gaps[next.words.length]!;
}

// An empty pair of braces that ends a line.
const EMPTY_BLOCK = /\{\}(?=\n|$)/g;

/**
 * A block the render left empty and a person filled, while the render changed what stands in front of it, such as a new
 * parameter: the head of the render with the content of the person. Null for anything else.
 */
function mergeFilledBlock(base: string, mine: string, theirs: string): string | null {
  // More than one empty block, such as a new method behind this one, leaves open which of them was filled.
  if ([base, theirs].some((side) => !side.trimEnd().endsWith('{}') || side.match(EMPTY_BLOCK)?.length !== 1)) return null;
  const head = base.slice(0, base.lastIndexOf('{}') + 1);
  if (!mine.startsWith(head)) return null;
  return theirs.slice(0, theirs.lastIndexOf('{}') + 1) + mine.slice(head.length);
}

// One whole import on a line, as TypeScript, Python and Java write it; not the first line of one that goes on below.
const IMPORT_LINE = /^\s*(import|from)\s.*[^\s{(\\,]\s*$/;
// The names a TypeScript import brings, in front of its `from`.
const IMPORTED_BEFORE = /^\s*import\s+(.+?)\s+from\s/;
// The names a Python import brings, behind `from x import`; else the last word of the line.
const IMPORTED_BEHIND = /^\s*from\s+\S+\s+import\s+(.+)$|([\p{L}\p{N}_$*]+)['";\s]*$/u;

const readImported = (line: string): string[] => {
  const before = IMPORTED_BEFORE.exec(line)?.[1];
  const behind = before === undefined ? IMPORTED_BEHIND.exec(line) : null;
  return readWords(before ?? behind?.[1] ?? behind?.[2] ?? '').words.filter((word) => !['{', '}', ',', '*', 'as', 'type'].includes(word));
};

/** Imports both sides added at one place: both are kept, unless they bring the same name from two places. Null for anything else. */
function mergeImports(base: string[], mine: string[], theirs: string[]): string[] | null {
  if (base.length > 0 || ![...mine, ...theirs].every((line) => IMPORT_LINE.test(line) && line.endsWith('\n'))) return null;
  const added = theirs.filter((line) => !mine.includes(line));
  const names = new Set(mine.flatMap(readImported));
  return added.some((line) => readImported(line).some((name) => names.has(name))) ? null : [...mine, ...added];
}

// The line an earlier render left where a body was missing, in any language: a throw, a raise or an answer 501, and `void args;`.
const PLACEHOLDER = /^\s*(void \w+;|.*not.?implemented.*)$/i;
// What may stand beside it: an empty line or a comment.
const BESIDE_PLACEHOLDER = /^\s*((\/\/|#).*)?$/;

const isPlaceholderOnly = (lines: string[]): boolean => {
  const texts = lines.map((line) => line.trimEnd());
  return texts.some((line) => PLACEHOLDER.test(line)) && texts.every((line) => PLACEHOLDER.test(line) || BESIDE_PLACEHOLDER.test(line));
};

/**
 * The text with each block that holds a placeholder alone written as the render has it now, `{}`: a body put in its place is then no clash.
 * Only blocks of the old render count: what a person wrote about something not implemented stays.
 */
function emptyPlaceholders(text: string, theirs: string, old: string): string {
  const rendered = new Set(linesOf(theirs).map((line) => line.trimEnd()));
  const lines = linesOf(text);
  const kept: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at]!;
    const head = line.trimEnd();
    const close = head.endsWith('{') && rendered.has(`${head}}`) ? lines.findIndex((each, index) => index > at && each.trim() === '}') : -1;
    if (close === -1 || !isPlaceholderOnly(lines.slice(at + 1, close)) || !old.includes(lines.slice(at, close).join(''))) kept.push(line);
    else {
      kept.push(`${head}}${lines[close]!.endsWith('\n') ? '\n' : ''}`);
      at = close;
    }
  }
  return kept.join('');
}

/**
 * The three-way merge, line by line and so finer than the one of git: a change only one side made is taken, also right
 * beside one of the other side, and the same change on both sides once. Line breaks and spaces moved by hand stay and
 * hold nothing up. Where both sides wrote different words into a line, the content keeps `mine` and the place is reported.
 */
export function mergeLines(before: string, current: string, theirs: string): MergeResult {
  const [base, mine] = [emptyPlaceholders(before, theirs, before), emptyPlaceholders(current, theirs, before)];
  const [baseLines, mineLines, theirLines] = [linesOf(base), linesOf(mine), linesOf(theirs)];
  const own = changedRegions(base, mine).flatMap(splitByLine);
  const other = changedRegions(base, theirs).flatMap(splitByLine);
  const content: string[] = [];
  const clashes: MergeClash[] = [];
  let at = 0;
  // The base line behind the last clash, while nothing followed it: clashes on neighbouring lines are one place.
  let openUntil = -1;
  // How far a side has moved against the base behind its last region.
  let ownShift = 0;
  let otherShift = 0;

  while (own.length > 0 || other.length > 0) {
    const [ownGroup, otherGroup]: [Region[], Region[]] = [[], []];
    // Of two changes at one place the insert comes first: it stands in front of the line the other one changes.
    const isOwnFirst = !other[0] || (own[0] !== undefined && (own[0].start - other[0].start || own[0].end - other[0].end) <= 0);
    const first = isOwnFirst ? own.shift()! : other.shift()!;
    (isOwnFirst ? ownGroup : otherGroup).push(first);
    let { start, end } = first;
    for (let grew = true; grew; ) {
      grew = false;
      for (const [side, group] of [[own, ownGroup], [other, otherGroup]] as const) {
        while (side[0] && meets(side[0], { start, end })) {
          start = Math.min(start, side[0].start);
          end = Math.max(end, side[0].end);
          group.push(side.shift()!);
          grew = true;
        }
      }
    }
    content.push(...baseLines.slice(at, start));
    const mineText = readSide(mineLines, ownGroup, ownShift, start, end);
    const theirText = readSide(theirLines, otherGroup, otherShift, start, end);
    const [ours, rendered] = [mineText.join(''), theirText.join('')];
    if (otherGroup.length === 0 || ours === rendered) content.push(...mineText);
    else if (ownGroup.length === 0) content.push(...theirText);
    // The render drops its placeholder, and a person had written the code there.
    else if (rendered.trim() === '' && isPlaceholderOnly(baseLines.slice(start, end))) content.push(...mineText);
    else {
      const old = baseLines.slice(start, end).join('');
      const merged = mergeImports(baseLines.slice(start, end), mineText, theirText)?.join('') ?? mergeSpace(old, ours, rendered) ?? mergeFilledBlock(old, ours, rendered);
      if (merged !== null) content.push(...linesOf(merged));
      else {
        const clash = { start: content.length, base: baseLines.slice(start, end), mine: mineText, theirs: theirText };
        const last = clashes.at(-1);
        if (last && openUntil === start && last.start + last.mine.length === content.length) {
          last.base.push(...clash.base);
          last.mine.push(...clash.mine);
          last.theirs.push(...clash.theirs);
        } else clashes.push(clash);
        content.push(...mineText);
        openUntil = end;
      }
    }
    at = end;
    ownShift = ownGroup.length > 0 ? ownGroup.at(-1)!.newEnd - ownGroup.at(-1)!.end : ownShift;
    otherShift = otherGroup.length > 0 ? otherGroup.at(-1)!.newEnd - otherGroup.at(-1)!.end : otherShift;
  }
  content.push(...baseLines.slice(at));
  return { content: content.join(''), clashes };
}
