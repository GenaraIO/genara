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
  it("places the nodes without a position, below the drawn ones, and leaves the drawn ones", () => {
    const canvas: { nodes: Record<string, { ref: unknown; position?: unknown }>; edges: Record<string, { fromNode: string; toNode: string }> } = {
      nodes: {
        actor: { ref: { type: "actor", id: "a1" }, position: { x: 40, y: 100 } },
        s: { ref: { type: "endpoint", id: "e1" } },
        d: { ref: { type: "database", id: "d1" }, position: { x: "1" } },
      },
      edges: { a: { fromNode: "actor", toNode: "s" }, b: { fromNode: "s", toNode: "d" } },
    };
    const placed = placeMissingPositions(canvas);
    expect(placed.nodes.actor!.position).toEqual({ x: 40, y: 100 });
    expect(placed.nodes.s!.position).toEqual({ x: COLUMN_WIDTH, y: 100 + ROW_HEIGHT });
    expect(placed.nodes.d!.position).toEqual({ x: 2 * COLUMN_WIDTH, y: 100 + ROW_HEIGHT });
    expect(canvas.nodes.s).toEqual({ ref: { type: "endpoint", id: "e1" } });
  });

  it("starts at the top of an empty canvas and returns a fully drawn one as it is", () => {
    const fresh = placeMissingPositions({ nodes: { s: {}, d: {} }, edges: { a: { fromNode: "s", toNode: "d" } } });
    expect(fresh.nodes).toEqual({ s: { position: { x: 0, y: 0 } }, d: { position: { x: COLUMN_WIDTH, y: 0 } } });
    const drawn = { nodes: { s: { position: { x: 0, y: 0 } } }, edges: {} };
    expect(placeMissingPositions(drawn)).toBe(drawn);
  });
});
