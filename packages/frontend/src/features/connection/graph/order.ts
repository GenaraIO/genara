/** The order in which the lines between columns cross least. */

/** A column from top to bottom: groups of keys, each group staying together. */
export type Column = string[][];

const SWEEPS = 12;
const PASSES = 24;

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function countCrossings(columns: Column[], right: ReadonlyMap<string, string[]>, rank: ReadonlyMap<string, number>): number {
  let crossings = 0;
  for (const column of columns) {
    const ends = column.flat().flatMap((key) => (right.get(key) ?? []).map((other) => rank.get(other)!).sort((a, b) => a - b));
    for (let a = 0; a < ends.length; a += 1) for (let b = a + 1; b < ends.length; b += 1) if (ends[a]! > ends[b]!) crossings += 1;
  }
  return crossings;
}

/**
 * Orders the groups of every column, and the keys in every group. `lines` go from a column to the next one; `pulls` join
 * two keys of the same column, which come closer where that crosses nothing. Without a gain the given order stays.
 */
export function orderColumns(columns: Column[], lines: readonly (readonly [string, string])[], pulls: readonly (readonly [string, string])[] = []): Column[] {
  const left = new Map<string, string[]>();
  const right = new Map<string, string[]>();
  const pulled = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, value: string) => void (map.get(key)?.push(value) ?? map.set(key, [value]));
  for (const [from, to] of lines) {
    add(right, from, to);
    add(left, to, from);
  }
  for (const [a, b] of pulls) {
    if (a === b) continue;
    add(pulled, a, b);
    add(pulled, b, a);
  }

  const now = columns.map((column) => column.map((group) => [...group]));
  const rank = new Map<string, number>();
  const rerank = (column: Column) => column.flat().forEach((key, at) => rank.set(key, at));
  now.forEach(rerank);

  /** How many crossings fewer when the upper group stands below the lower one. */
  const gain = (upper: string[], lower: string[]): number => {
    let sum = 0;
    for (const beside of [left, right]) {
      const ranks = (group: string[]) => group.flatMap((key) => (beside.get(key) ?? []).map((other) => rank.get(other)!));
      const below = ranks(lower);
      for (const a of ranks(upper)) for (const b of below) sum += Math.sign(a - b);
    }
    return sum;
  };
  /** How much shorter the lines inside the column get when two neighbours change places. */
  const pull = (upper: string, lower: string): number => {
    const shorter = (key: string, other: string, to: number) =>
      (pulled.get(key) ?? []).reduce((sum, end) => (end === other ? sum : sum + Math.abs(rank.get(end)! - rank.get(key)!) - Math.abs(rank.get(end)! - to)), 0);
    return shorter(upper, lower, rank.get(lower)!) + shorter(lower, upper, rank.get(upper)!);
  };
  /** Neighbours change places as long as that takes a crossing away. */
  const settle = () => {
    for (let pass = 0; pass < PASSES; pass += 1) {
      let moved = false;
      for (const column of now) {
        for (const group of column) {
          for (let i = 0; i + 1 < group.length; i += 1) {
            const [upper, lower] = [group[i]!, group[i + 1]!];
            const fewer = gain([upper], [lower]);
            if (fewer < 0 || (fewer === 0 && pull(upper, lower) <= 0)) continue;
            [group[i], group[i + 1]] = [lower, upper];
            rank.set(lower, rank.get(upper)!);
            rank.set(upper, rank.get(lower)! + 1);
            moved = true;
          }
        }
        for (let i = 0; i + 1 < column.length; i += 1) {
          if (gain(column[i]!, column[i + 1]!) <= 0) continue;
          [column[i], column[i + 1]] = [column[i + 1]!, column[i]!];
          rerank(column);
          moved = true;
        }
      }
      if (!moved) return;
    }
  };

  let best = columns;
  let fewest = Infinity;
  const keep = () => {
    settle();
    const crossings = countCrossings(now, right, rank);
    if (crossings >= fewest) return;
    fewest = crossings;
    best = now.map((column) => column.map((group) => [...group]));
  };
  keep();
  // Each column by the mean place of its neighbours, back and forth.
  for (let sweep = 0; sweep < SWEEPS && fewest > 0; sweep += 1) {
    const forward = sweep % 2 === 0;
    const beside = forward ? left : right;
    for (const column of forward ? now.slice(1) : now.slice(0, -1).reverse()) {
      const weight = (group: string[]) => {
        const ranks = group.flatMap((key) => (beside.get(key) ?? []).map((other) => rank.get(other)!));
        return ranks.length > 0 ? mean(ranks) : mean(group.map((key) => rank.get(key)!));
      };
      const sorted = <T,>(items: T[], weightOf: (item: T) => number) => {
        const weights = new Map(items.map((item) => [item, weightOf(item)]));
        items.sort((a, b) => weights.get(a)! - weights.get(b)!);
      };
      for (const group of column) sorted(group, (key) => weight([key]));
      sorted(column, weight);
      rerank(column);
    }
    keep();
  }
  return best;
}
