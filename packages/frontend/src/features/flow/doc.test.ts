import { expect, test } from "bun:test";
import { addNode, docFromCanvas, moveNode, readCanvas } from "./doc";

test("a canvas opened and saved again keeps the keys of its boxes and arrows", () => {
  const canvas = {
    nodes: {
      page: { ref: { type: "endpoint" as const, id: "e1" }, position: { x: 0, y: 0 } },
      store: { ref: { type: "database" as const, id: "d1" }, position: { x: 200, y: 40 } },
    },
    edges: { reads: { fromNode: "page", toNode: "store", connectionId: "c1" } },
  };
  const doc = docFromCanvas(canvas);
  expect(readCanvas(doc)).toEqual(canvas);

  moveNode(doc, "store", { x: 300, y: 40 });
  const added = addNode(doc, { type: "function", id: "f1" }, { x: 10, y: 10 });
  const saved = readCanvas(doc);
  expect(saved.edges).toEqual(canvas.edges);
  expect(Object.keys(saved.nodes).sort()).toEqual([added, "page", "store"].sort());
  expect(saved.nodes.store!.position).toEqual({ x: 300, y: 40 });
});
