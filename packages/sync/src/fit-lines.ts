import { changedRegions, linesOf } from '@genara-io/engine';
import { compareLines, fitWords } from './fit-words';

type Region = ReturnType<typeof changedRegions>[number];

/** `mine` with every line change that fits, and `base`, the old render with the same changes: what is left differs from the new render. */
export type Fitted = { base: string; mine: string };

type Edit = { start: number; end: number; lines: string[] };

const countLines = (lines: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
};

/** Where the lines stand in a row; -1 when nowhere or more than once. */
function findOnce(lines: string[], wanted: string[]): number {
  let found = -1;
  for (let at = lines.indexOf(wanted[0]!); at !== -1; at = lines.indexOf(wanted[0]!, at + 1)) {
    if (!wanted.every((line, offset) => lines[at + offset] === line)) continue;
    if (found !== -1) return -1;
    found = at;
  }
  return found;
}

// Two lines that share more than half of their names are one line that was changed.
const SAME_LINE = 0.5;

/** The best match above SAME_LINE, or -1; two that match alike are no match. */
function findSimilar(line: string, others: string[]): number {
  const scores = others.map((other) => compareLines(line, other));
  const best = Math.max(SAME_LINE, ...scores);
  return best > SAME_LINE && scores.indexOf(best) === scores.lastIndexOf(best) ? scores.indexOf(best) : -1;
}

/**
 * A change per line: old and new lines pair up one by one, or by what they share when there are more of one kind. Each
 * group is taken or left as a whole: a line that became several is not put in by half.
 */
function splitByLine(region: Region, base: string[], next: string[]): Region[][] {
  const { start, end, newStart, newEnd } = region;
  if (start === end || newStart === newEnd) return [[region]];
  const isEven = end - start === newEnd - newStart;
  const regions: Region[] = [];
  let [at, newAt] = [start, newStart];
  const close = (until: number, newUntil: number): void => {
    if (at < until || newAt < newUntil) regions.push({ start: at, end: until, newStart: newAt, newEnd: newUntil });
  };
  for (let line = start; line < end; line += 1) {
    const similar = isEven ? 0 : findSimilar(base[line]!, next.slice(newAt, newEnd));
    if (similar === -1) continue;
    const newLine = newAt + similar;
    close(line, newLine);
    regions.push({ start: line, end: line + 1, newStart: newLine, newEnd: newLine + 1 });
    [at, newAt] = [line + 1, newLine + 1];
  }
  close(end, newEnd);
  return isEven ? regions.map((each) => [each]) : [regions];
}

/**
 * Puts the change of a render into a file that was edited by hand, a line at a time: each old line is looked up wherever it
 * stands now, and a new line goes behind the one in front of it, so lines a person moved do not hold the change up, in any
 * language. A line that is there more than once takes its neighbours along until the place is clear; in a line that was
 * edited only the words that changed are replaced. What does not fit stays out of both texts, for the merge.
 */
export function fitLines(before: string, current: string, after: string): Fitted {
  const [base, mine, next] = [linesOf(before), linesOf(current), linesOf(after)];
  const [inBase, inMine] = [countLines(base), countLines(mine)];
  const isClear = (line: string): boolean => line.trim() !== '' && inBase.get(line) === 1 && inMine.get(line) === 1;

  const gone = base.filter((line) => line.trim() !== '' && !inMine.has(line));
  const own = mine.filter((line) => line.trim() !== '' && !inBase.has(line));

  /** Where a line of the old render stands: as it was, or as a person edited it; -1 when it is gone or not clear. */
  const findLine = (line: string | undefined): number => {
    if (line === undefined) return -1;
    if (isClear(line)) return mine.indexOf(line);
    if (line.trim() === '' || inBase.get(line) !== 1 || inMine.has(line)) return -1;
    const edited = own[findSimilar(line, own)];
    return edited !== undefined && inMine.get(edited) === 1 && gone[findSimilar(edited, gone)] === line ? mine.indexOf(edited) : -1;
  };

  /** Behind which line new ones go. A line a person opened, `{}` to `{`, ends in another way: what follows it is its body, no place for a new line. */
  const findPlaceBehind = (line: string | undefined): number => {
    const at = findLine(line);
    return at === -1 || line!.trimEnd().at(-1) !== mine[at]!.trimEnd().at(-1) ? -1 : at + 1;
  };

  /** The place of a region with as many lines around it as it takes to be there once. */
  const findGrown = (region: Region): number => {
    let { start, end } = region;
    while ((start === end || findOnce(base, base.slice(start, end)) === -1) && (start > 0 || end < base.length)) {
      start = Math.max(0, start - 1);
      end = Math.min(base.length, end + 1);
    }
    const at = start === end ? -1 : findOnce(mine, base.slice(start, end));
    return at === -1 ? -1 : at + region.start - start;
  };

  /** Whether a person put lines of their own between two lines that still follow each other. */
  const isFilled = (line: string, following: string): boolean => {
    const from = mine.indexOf(line) + 1;
    const own = mine.slice(from).findIndex((each) => inBase.has(each));
    return own > 0 && mine[from + own] === following;
  };

  /** Of new lines: whether a person wrote all of them already, or only some. Lines the old render had too say nothing. */
  const readWritten = (lines: string[]): 'all' | 'some' | 'none' => {
    const fresh = lines.filter((line) => line.trim() !== '' && !inBase.has(line));
    const there = fresh.filter((line) => inMine.has(line)).length;
    return there === 0 ? 'none' : there === fresh.length ? 'all' : 'some';
  };

  const fit = (region: Region): Edit[] | null => {
    const old = base.slice(region.start, region.end);
    const added = next.slice(region.newStart, region.newEnd);
    const written = readWritten(added);
    if (written === 'some') return null;
    const lines = written === 'all' ? [] : added;
    if (old.length === 0) {
      if (written === 'all') return [];
      const [behind, following] = [findPlaceBehind(base[region.start - 1]), findLine(base[region.start])];
      const at = behind !== -1 ? behind : following !== -1 ? following : findGrown(region);
      return at === -1 ? null : [{ start: at, end: at, lines }];
    }
    if (old.every(isClear)) {
      // Half of a method that was removed is worse than a conflict: a line written into the run keeps all of it.
      if (old.some((line, index) => index > 0 && isFilled(old[index - 1]!, line))) return null;
      return old.map((line, index) => ({ start: mine.indexOf(line), end: mine.indexOf(line) + 1, lines: index === 0 ? lines : [] }));
    }
    const at = findGrown(region);
    if (at !== -1) return [{ start: at, end: at + old.length, lines }];
    const edited = old.length === 1 && added.length === 1 ? findLine(old[0]) : -1;
    const merged = edited === -1 ? null : fitWords(old[0]!, mine[edited]!, added[0]!);
    return merged === null ? null : [{ start: edited, end: edited + 1, lines: [merged] }];
  };

  // A last line without its line break can only stand at the end.
  const isWhole = ({ start, end, lines }: Edit): boolean => lines.length === 0 || ((start === 0 || mine[start - 1]!.endsWith('\n')) && (end === mine.length || lines.at(-1)!.endsWith('\n')));

  const taken = new Set<number>();
  const edits: Edit[] = [];
  const advanced: string[] = [];
  let baseAt = 0;
  for (const group of changedRegions(before, after).flatMap((region) => splitByLine(region, base, next))) {
    const [first, last] = [group[0]!, group.at(-1)!];
    const fits = group.map(fit);
    const found = fits.flatMap((each) => each ?? []);
    const touched = found.flatMap(({ start, end }) => Array.from({ length: end - start }, (_, offset) => start + offset));
    const isTaken = !fits.includes(null) && found.every(isWhole) && new Set(touched).size === touched.length && !touched.some((line) => taken.has(line));
    advanced.push(...base.slice(baseAt, first.start), ...(isTaken ? next.slice(first.newStart, last.newEnd) : base.slice(first.start, last.end)));
    baseAt = last.end;
    if (!isTaken) continue;
    touched.forEach((line) => taken.add(line));
    edits.push(...found);
  }
  advanced.push(...base.slice(baseAt));

  const result: string[] = [];
  let mineAt = 0;
  for (const { start, end, lines } of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    result.push(...mine.slice(mineAt, start), ...lines);
    mineAt = end;
  }
  return { base: advanced.join(''), mine: [...result, ...mine.slice(mineAt)].join('') };
}
