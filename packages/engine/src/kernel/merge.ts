import { diffLines } from 'diff';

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

/** What a side made of the base lines [start, end), which hold all of the regions and no other change of that side. */
function readSide(lines: string[], regions: Region[], shift: number, start: number, end: number): string[] {
  const first = regions[0];
  const last = regions.at(-1);
  if (!first || !last) return lines.slice(start + shift, end + shift);
  return lines.slice(first.newStart - (first.start - start), last.newEnd + (end - last.end));
}

/**
 * The three-way merge of git, by lines: a change only one side made is taken, the same change on both sides once. Where
 * they differ over the same or touching lines, the content keeps `mine` and the place is reported.
 */
export function mergeLines(base: string, mine: string, theirs: string): MergeResult {
  const [baseLines, mineLines, theirLines] = [linesOf(base), linesOf(mine), linesOf(theirs)];
  const [own, other] = [changedRegions(base, mine), changedRegions(base, theirs)];
  const content: string[] = [];
  const clashes: MergeClash[] = [];
  let at = 0;
  // How far a side has moved against the base behind its last region.
  let ownShift = 0;
  let otherShift = 0;

  while (own.length > 0 || other.length > 0) {
    let start = Math.min(own[0]?.start ?? Infinity, other[0]?.start ?? Infinity);
    let end = start;
    const [ownGroup, otherGroup]: [Region[], Region[]] = [[], []];
    // Regions that meet belong together, also when they only touch: which of two inserts comes first is not known.
    for (let grew = true; grew; ) {
      grew = false;
      for (const [side, group] of [[own, ownGroup], [other, otherGroup]] as const) {
        while (side[0] && side[0].start <= end) {
          end = Math.max(end, side[0].end);
          group.push(side.shift()!);
          grew = true;
        }
      }
    }
    start = Math.min(start, end);
    content.push(...baseLines.slice(at, start));
    const mineText = readSide(mineLines, ownGroup, ownShift, start, end);
    const theirText = readSide(theirLines, otherGroup, otherShift, start, end);
    if (otherGroup.length === 0 || mineText.join('') === theirText.join('')) content.push(...mineText);
    else if (ownGroup.length === 0) content.push(...theirText);
    else {
      clashes.push({ start: content.length, base: baseLines.slice(start, end), mine: mineText, theirs: theirText });
      content.push(...mineText);
    }
    at = end;
    ownShift = ownGroup.length > 0 ? ownGroup.at(-1)!.newEnd - ownGroup.at(-1)!.end : ownShift;
    otherShift = otherGroup.length > 0 ? otherGroup.at(-1)!.newEnd - otherGroup.at(-1)!.end : otherShift;
  }
  content.push(...baseLines.slice(at));
  return { content: content.join(''), clashes };
}
