import { changedRegions } from '@genara-io/engine';

// A name with what belongs to it, such as ./b, 1.2.3 or @app/x-y, or one other character that is no space.
const WORD = /[\p{L}\p{N}_$.@/^~-]+|[^\s]/gu;
// A word that holds a letter or a digit.
const NAME = /[\p{L}\p{N}]/u;
// A line that lists imported names, whose order means nothing.
const IMPORT = /^\s*(import|from|use)\b/;

type Word = { gap: string; text: string };

/** The words of a line with the space in front of each, and the space behind the last one. */
function readWords(line: string): { words: Word[]; tail: string } {
  const words: Word[] = [];
  let at = 0;
  for (const match of line.matchAll(WORD)) {
    words.push({ gap: line.slice(at, match.index), text: match[0] });
    at = match.index + match[0].length;
  }
  return { words, tail: line.slice(at) };
}

const joinWords = (words: Word[]): string => words.map(({ text }) => `${text}\n`).join('');
const readNames = (line: string): string[] => (line.match(WORD) ?? []).filter((word) => NAME.test(word));

/** How much two lines share, by their names: 1 for all, 0 for none. */
export function compareLines(left: string, right: string): number {
  const [own, other] = [readNames(left), readNames(right)];
  const rest = [...other];
  const shared = own.filter((name) => {
    const at = rest.indexOf(name);
    if (at !== -1) rest.splice(at, 1);
    return at !== -1;
  });
  return own.length + other.length === 0 ? 0 : (2 * shared.length) / (own.length + other.length);
}

/** Where a name stands that is there once. */
function findName(words: Word[], name: string): number | undefined {
  const found = words.flatMap(({ text }, index) => (text === name && NAME.test(text) ? [index] : []));
  return found.length === 1 ? found[0] : undefined;
}

/** A name in a list with one comma beside it, in whatever order the names stand; null when it is not there once. */
function findListed(words: Word[], name: string): { start: number; end: number } | null {
  const at = findName(words, name);
  if (at === undefined) return null;
  if (words[at + 1]?.text === ',') return { start: at, end: at + 2 };
  return words[at - 1]?.text === ',' ? { start: at - 1, end: at + 1 } : null;
}

/**
 * A line edited by hand with the words the render changed in it, each on its own; the rest of the line stays as it is.
 * Null when both changed the same word, or put different words in one place where the order counts.
 */
export function fitWords(before: string, current: string, after: string): string | null {
  const [base, own, next] = [readWords(before), readWords(current), readWords(after)];
  // Where each word of the old line stands in the edited one.
  const places = new Map<number, number>();
  let [baseAt, ownAt] = [0, 0];
  for (const region of [...changedRegions(joinWords(base.words), joinWords(own.words)), { start: base.words.length, end: 0, newStart: 0, newEnd: 0 }]) {
    while (baseAt < region.start) places.set(baseAt++, ownAt++);
    [baseAt, ownAt] = [region.end, region.newEnd];
  }
  const known = new Set(base.words.map(({ text }) => text));
  const written = new Set(own.words.map(({ text }) => text).filter((text) => !known.has(text)));

  const edits: { start: number; end: number; words: Word[] }[] = [];
  const gaps = new Map<number, string>();
  for (const { start, end, newStart, newEnd } of changedRegions(joinWords(base.words), joinWords(next.words))) {
    const words = next.words.slice(newStart, newEnd);
    // The word behind the change stands as far from it as in the render, unless a person moved it.
    const behind = places.get(end);
    if (behind !== undefined && (start === 0 || own.words[behind]!.gap === base.words[end]!.gap)) gaps.set(behind, next.words[newEnd]!.gap);
    if (start < end) {
      const first = places.get(start);
      const names = base.words.slice(start, end).filter(({ text }) => NAME.test(text));
      if (words.length === 0 && names.length === 1 && IMPORT.test(before)) {
        const listed = findListed(own.words, names[0]!.text);
        if (listed === null) return null;
        edits.push({ ...listed, words: [] });
        continue;
      }
      if (first === undefined || Array.from({ length: end - start }, (_, offset) => places.get(start + offset)).some((place, offset) => place !== first + offset)) return null;
      // The space in front of the first word is the one of the edited line.
      edits.push({ start: first, end: first + end - start, words: words.map((word, index) => (index === 0 ? { ...word, gap: own.words[first]!.gap } : word)) });
      continue;
    }
    const fresh = words.filter(({ text }) => NAME.test(text) && !known.has(text));
    if (fresh.length > 0 && fresh.every(({ text }) => written.has(text))) continue;
    if (fresh.some(({ text }) => written.has(text))) return null;
    const moved = start > 0 && IMPORT.test(before) ? findName(own.words, base.words[start - 1]!.text) : undefined;
    const previous = start === 0 ? -1 : (places.get(start - 1) ?? moved);
    const following = start === base.words.length ? own.words.length : places.get(start);
    if (previous === undefined) return null;
    // Words of one's own in the same gap: which comes first is only of no matter among imported names.
    if (following !== previous + 1 && !IMPORT.test(before)) return null;
    edits.push({ start: previous + 1, end: previous + 1, words: start === 0 ? words.map((word, index) => (index === 0 ? { ...word, gap: own.words[0]!.gap } : word)) : words });
  }

  const spaced = own.words.map((word, index) => ({ ...word, gap: gaps.get(index) ?? word.gap }));
  const result: Word[] = [];
  let at = 0;
  for (const edit of edits.sort((left, right) => left.start - right.start || left.end - right.end)) {
    result.push(...spaced.slice(at, edit.start), ...edit.words);
    at = edit.end;
  }
  result.push(...spaced.slice(at));
  return result.map(({ gap, text }) => gap + text).join('') + own.tail;
}
