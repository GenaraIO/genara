import { describe, expect, it } from "bun:test";
import { COLUMN_WIDTH, ROW_HEIGHT, layeredLayout, placeMissingPositions } from "@/types/index.js";

describe("layeredLayout", () => {
  it("puts a caller left of its callee, stacks one depth, and survives a cycle", () => {
    const layout = layeredLayout(["a", "b", "c", "d"], [["a", "b"], ["a", "c"], ["c", "a"], ["b", "x"], ["d", "d"]]);
    // a visits c first; c's edge back into a is dropped, so c starts the chain c → a → b.
    expect(layout.get("c")).toEqual({ x: 0, y: 0 });
    expect(layout.get("a")).toEqual({ x: COLUMN_WIDTH, y: 0 });
    expect(layout.get("b")).toEqual({ x: 2 * COLUMN_WIDTH, y: 0 });
    expect(layout.get("d")).toEqual({ x: 0, y: ROW_HEIGHT });
  });
});

describe("placeMissingPositions", () => {
  it("places the elements without a position, below the drawn ones, and leaves the drawn ones", () => {
    const canvas = {
      elements: {
        actor: { type: "actor", position: { x: 40, y: 100 } },
        s: { type: "service" },
        d: { type: "database", position: { x: "1" } },
      },
      connectors: { a: { originId: "actor", destinationId: "s" }, b: { originId: "s", destinationId: "d" } },
    };
    const placed = placeMissingPositions(canvas);
    expect(placed.elements.actor.position).toEqual({ x: 40, y: 100 });
    expect(placed.elements.s.position).toEqual({ x: COLUMN_WIDTH, y: 100 + ROW_HEIGHT });
    expect(placed.elements.d.position).toEqual({ x: 2 * COLUMN_WIDTH, y: 100 + ROW_HEIGHT });
    expect(canvas.elements.s).toEqual({ type: "service" });
  });

  it("starts at the top of an empty canvas and returns a fully drawn one as it is", () => {
    const fresh = placeMissingPositions({ elements: { s: {}, d: {} }, connectors: { a: { originId: "s", destinationId: "d" } } });
    expect(fresh.elements).toEqual({ s: { position: { x: 0, y: 0 } }, d: { position: { x: COLUMN_WIDTH, y: 0 } } });
    const drawn = { elements: { s: { position: { x: 0, y: 0 } } }, connectors: {} };
    expect(placeMissingPositions(drawn)).toBe(drawn);
  });
});
