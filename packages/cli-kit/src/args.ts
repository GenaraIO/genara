// The nearest word to a mistyped one, for "did you mean" hints.

/** Edit distance between two words, counting a swap of neighbours as one step; small values mean a typo. */
export function measureDistance(first: string, second: string): number {
  const table: number[][] = Array.from({ length: first.length + 1 }, (_, row) => [row, ...Array<number>(second.length).fill(0)]);
  for (let column = 1; column <= second.length; column += 1) table[0]![column] = column;
  for (let row = 1; row <= first.length; row += 1) {
    for (let column = 1; column <= second.length; column += 1) {
      const same = first[row - 1] === second[column - 1];
      let best = Math.min(table[row - 1]![column]! + 1, table[row]![column - 1]! + 1, table[row - 1]![column - 1]! + (same ? 0 : 1));
      if (row > 1 && column > 1 && first[row - 1] === second[column - 2] && first[row - 2] === second[column - 1]) best = Math.min(best, table[row - 2]![column - 2]! + 1);
      table[row]![column] = best;
    }
  }
  return table[first.length]![second.length]!;
}

/** The candidate closest to the word, or undefined when none is near enough to be a typo. */
export function findClosest(word: string, candidates: string[]): string | undefined {
  const scored = candidates.map((candidate) => ({ candidate, distance: candidate.startsWith(word) && word.length >= 2 ? 0 : measureDistance(word, candidate) }));
  const best = scored.sort((left, right) => left.distance - right.distance)[0];
  return best && best.distance <= Math.max(2, Math.floor(word.length / 3)) ? best.candidate : undefined;
}

const isOption = (word: string): boolean => word.startsWith('-') && word !== '-';

// A long option with an optional =value: --name, --name=value. The name keeps letters, digits and dashes.
const LONG_OPTION = /^--([A-Za-z][A-Za-z0-9-]*)(?:=(.*))?$/s;
