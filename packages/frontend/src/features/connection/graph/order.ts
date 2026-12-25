/** The order in which the lines between columns cross least. */

/** A column from top to bottom: groups of keys, each group staying together. */
export type Column = string[][];

const SWEEPS = 12;
/** So many sweeps in a row without a gain are enough. */
const PATIENCE = 4;
const PASSES = 24;
/** How often it starts over from another order, as long as lines cross: fewer times the more lines there are. */
const STARTS = { most: 40, least: 2, work: 6000 };

/** The same numbers every time, so a picture looks the same every time. */
const randomFrom = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** How many crossings `lines` have between the columns as they stand. */
export function crossingsOf(columns: Column[], lines: readonly (readonly [string, string])[]): number {
  const right = new Map<string, string[]>();
  for (const [from, to] of lines) right.set(from, [...(right.get(from) ?? []), to]);
  return countCrossings(columns, right, new Map(columns.flatMap((column) => column.flat().map((key, at): [string, number] => [key, at]))));
}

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
 *
 * It sorts each column by the mean place of what the lines lead to, back and forth (Sugiyama), and then lets each key
 * go to the place in its column where it crosses least (sifting). Both only find the next best order from where they
 * start, so they start several times.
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

  /** Where the lines of some keys end in the column before and in the one after. */
  const endsOf = (keys: string[]): [number[], number[]] => {
    const ends = (beside: Map<string, string[]>) => keys.flatMap((key) => (beside.get(key) ?? []).map((other) => rank.get(other)!));
    return [ends(left), ends(right)];
  };
  /** How many crossings fewer when the upper one stands below the lower one. */
  const gain = (upper: [number[], number[]], lower: [number[], number[]]): number => {
    let sum = 0;
    for (const side of [0, 1] as const) for (const a of upper[side]) for (const b of lower[side]) sum += a > b ? 1 : a < b ? -1 : 0;
    return sum;
  };
  /** How much shorter the lines inside the column get when two neighbours change places. */
  const pull = (upper: string, lower: string): number => {
    const shorter = (key: string, other: string, to: number) =>
      (pulled.get(key) ?? []).reduce((sum, end) => (end === other ? sum : sum + Math.abs(rank.get(end)! - rank.get(key)!) - Math.abs(rank.get(end)! - to)), 0);
    return shorter(upper, lower, rank.get(lower)!) + shorter(lower, upper, rank.get(upper)!);
  };
  /** Each item goes to the place among the others where it crosses least; true when one did. */
  const sift = <T,>(items: T[], keysOf: (item: T) => string[]): boolean => {
    if (items.length < 2) return false;
    let moved = false;
    const ends = new Map(items.map((item) => [item, endsOf(keysOf(item))]));
    for (const item of [...items]) {
      const own = ends.get(item)!;
      const at = items.indexOf(item);
      let most = 0;
      let target = at;
      let sum = 0;
      for (let i = at - 1; i >= 0; i -= 1) {
        sum += gain(ends.get(items[i]!)!, own);
        if (sum > most) [most, target] = [sum, i];
      }
      sum = 0;
      for (let i = at + 1; i < items.length; i += 1) {
        sum += gain(own, ends.get(items[i]!)!);
        if (sum > most) [most, target] = [sum, i];
      }
      if (target === at) continue;
      items.splice(at, 1);
      items.splice(target, 0, item);
      moved = true;
    }
    return moved;
  };
  /** Neighbours change places where that crosses nothing and brings together what is joined inside the column. */
  const draw = (group: string[]): boolean => {
    let moved = false;
    for (let i = 0; i + 1 < group.length; i += 1) {
      const [upper, lower] = [group[i]!, group[i + 1]!];
      if (pull(upper, lower) <= 0 || gain(endsOf([upper]), endsOf([lower])) !== 0) continue;
      [group[i], group[i + 1]] = [lower, upper];
      rank.set(lower, rank.get(upper)!);
      rank.set(upper, rank.get(lower)! + 1);
      moved = true;
    }
    return moved;
  };
  const settle = () => {
    for (let pass = 0; pass < PASSES; pass += 1) {
      let moved = false;
      for (const column of now) {
        for (const group of column) if (sift(group, (key) => [key])) moved = true;
        if (sift(column, (group) => group)) moved = true;
        rerank(column);
        if (pulls.length > 0) for (const group of column) if (draw(group)) moved = true;
      }
      if (!moved) return;
    }
  };

  let best = columns;
  let fewest = Infinity;
  /** Remembers the order when it crosses less than every one before; true when it does. */
  const keep = (): boolean => {
    settle();
    const crossings = countCrossings(now, right, rank);
    if (crossings >= fewest) return false;
    fewest = crossings;
    best = now.map((column) => column.map((group) => [...group]));
    return true;
  };
  /** Each column by the mean place of its neighbours, back and forth. */
  const sweep = () => {
    for (let round = 0, idle = 0; round < SWEEPS && idle < PATIENCE && fewest > 0; round += 1) {
      const forward = round % 2 === 0;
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
      idle = keep() ? 0 : idle + 1;
    }
  };

  keep();
  sweep();
  const random = randomFrom(lines.length + 1);
  const shuffle = <T,>(items: T[]) => {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const other = Math.floor(random() * (i + 1));
      [items[i], items[other]] = [items[other]!, items[i]!];
    }
  };
  const starts = Math.max(STARTS.least, Math.min(STARTS.most, Math.floor(STARTS.work / (lines.length + 1))));
  for (let start = 0; start < starts && fewest > 0; start += 1) {
    for (const column of now) {
      column.forEach((group) => shuffle(group));
      shuffle(column);
      rerank(column);
    }
    sweep();
  }
  return best;
}
