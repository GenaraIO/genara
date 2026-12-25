import { describe, expect, it } from "bun:test";
import { assignLayers, turnBackward, turnFewest, type Span } from "./layers";
import { crossingsOf, orderColumns } from "./order";

/** The same numbers on every run. */
const numbers = (seed: number) => (below: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return Math.floor((seed / 0x80000000) * below);
};
const permutations = <T,>(items: T[]): T[][] => (items.length < 2 ? [items] : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])));
const lengthOf = (layerOf: ReadonlyMap<string, number>, spans: Span[]) => spans.reduce((sum, { from, to }) => sum + layerOf.get(to)! - layerOf.get(from)!, 0);

describe("the columns", () => {
  it("makes the lines together as short as any columns can, each leading to a later one", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = numbers(seed);
      const ids = ["a", "b", "c", "d", "e", "f"];
      // A tree holds the cards together, some more lines make it less obvious.
      const spans = ids.slice(1).map((to, i): Span => ({ from: ids[random(i + 1)]!, to }));
      for (let i = 0; i < 3; i += 1) {
        const from = random(5);
        spans.push({ from: ids[from]!, to: ids[from + 1 + random(5 - from)]! });
      }
      let shortest = Infinity;
      for (let code = 0; code < 6 ** 6; code += 1) {
        const layerOf = new Map(ids.map((id, i): [string, number] => [id, Math.floor(code / 6 ** i) % 6]));
        if (spans.every(({ from, to }) => layerOf.get(to)! > layerOf.get(from)!)) shortest = Math.min(shortest, lengthOf(layerOf, spans));
      }
      const layerOf = assignLayers(ids, spans);
      expect(spans.every(({ from, to }) => layerOf.get(to)! > layerOf.get(from)!)).toBe(true);
      expect(Math.min(...layerOf.values())).toBe(0);
      expect(lengthOf(layerOf, spans)).toBe(shortest);
    }
  });

  it("turns one line of a circle, and none where there is no circle", () => {
    const line = (a: string, b: string) => ({ id: a + b, a, b });
    const turned = (turn: typeof turnFewest, lines: ReturnType<typeof line>[]) => lines.filter(({ id, a }) => turn(["a", "b", "c", "d"], lines).get(id)!.from !== a).length;
    const circle = [line("a", "b"), line("b", "c"), line("c", "a"), line("c", "d")];
    for (const turn of [turnBackward, turnFewest]) {
      expect(turned(turn, circle)).toBe(1);
      expect(turned(turn, [circle[0]!, circle[1]!, circle[3]!])).toBe(0);
    }
  });
});

describe("the order in the columns", () => {
  it("crosses as little as any order of three columns does", () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = numbers(seed);
      const columns = [["a", "b", "c", "d"], ["k", "l", "m", "n"], ["w", "x", "y", "z"]];
      const lines = Array.from({ length: 14 }, (): [string, string] => {
        const at = random(2);
        return [columns[at]![random(4)]!, columns[at + 1]![random(4)]!];
      });
      let fewest = Infinity;
      for (const middle of permutations(columns[1]!)) {
        // The outer columns do not touch each other, so each finds its best order alone.
        const best = (side: 0 | 2) => Math.min(...permutations(columns[side]!).map((outer) => crossingsOf(side === 0 ? [[outer], [middle]] : [[middle], [outer]], lines.filter(([from]) => (side === 0) === columns[0]!.includes(from)))));
        fewest = Math.min(fewest, best(0) + best(2));
      }
      expect(crossingsOf(orderColumns(columns.map((column) => [column]), lines), lines)).toBe(fewest);
    }
  });
});
