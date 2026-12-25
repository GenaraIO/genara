import { describe, expect, it } from "bun:test";
import { buildEdges, buildGraph } from "@/features/connection/graph/model";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { FlowPalette } from "@core/schemas/flow";
import { connectionIdOf, type ElementRef } from "@genara-io/model";
import { arrangeFlow, isUntouched } from "./arrange";
import { toFlow } from "./canvas";
import type { FlowGraph } from "./doc";

const ref = (type: ElementRef["type"], id: string) => ({ type, id }) as ElementRef;
const flow: FlowGraph = {
  nodes: [
    { key: "a", ref: ref("actor", "world"), position: { x: 0, y: 0 } },
    { key: "b", ref: ref("endpoint", "orders"), position: { x: 280, y: 0 } },
    { key: "c", ref: ref("database", "db"), position: { x: 560, y: 0 } },
    { key: "d", ref: ref("event", "gone"), position: { x: 560, y: 160 } },
  ],
  edges: [
    { key: "1", fromNode: "a", toNode: "b" },
    { key: "2", fromNode: "b", toNode: "c" },
    { key: "3", fromNode: "b", toNode: "d" },
  ],
};

describe("arrangeFlow", () => {
  it("places callers left of what they call, whatever order the flow is read in", () => {
    const { positions, routes } = arrangeFlow(flow);
    expect(positions.get("a")!.x).toBeLessThan(positions.get("b")!.x);
    expect(positions.get("b")!.x).toBeLessThan(positions.get("c")!.x);
    expect([...routes.keys()].sort()).toEqual(["1", "2", "3"]);
    const turned = arrangeFlow({ nodes: [...flow.nodes].reverse(), edges: [...flow.edges].reverse() });
    expect(Object.fromEntries(turned.positions)).toEqual(Object.fromEntries(positions));
  });

  it("takes an arrow that leads back to its own box and an empty flow", () => {
    expect(arrangeFlow({ ...flow, edges: [...flow.edges, { key: "4", fromNode: "b", toNode: "b" }] }).routes.has("4")).toBe(false);
    expect(arrangeFlow({ nodes: [], edges: [] }).positions.size).toBe(0);
  });

  it("knows a flow in which nobody has moved anything", () => {
    expect(isUntouched(flow)).toBe(true);
    expect(isUntouched({ ...flow, nodes: [...flow.nodes, { key: "e", ref: ref("actor", "x"), position: { x: 300, y: 0 } }] })).toBe(false);
  });
});

describe("toFlow", () => {
  const palette: FlowPalette = {
    endpoints: [{ id: "orders", label: "GET /orders", serviceId: "s", detail: "shop" }],
    functions: [], events: [], cronJobs: [], tools: [],
    databases: [{ id: "db", label: "orders-db" }],
    actors: [{ id: "world", label: "World" }],
    services: [{ id: "s", name: "shop" }],
  };
  const end = (type: ElementRef["type"], id: string) => ({ type, id, label: id });
  const saved: ConnectionResponse = { id: connectionIdOf(ref("endpoint", "orders"), ref("database", "db")), from: end("endpoint", "orders"), to: end("database", "db"), access: "read", flows: [], createdAt: "", updatedAt: "" };
  const graph = buildGraph(palette, [], [saved]);
  const { nodes, edges } = toFlow(flow, { graph, edges: buildEdges(graph, [saved]) });

  it("shows every box as the card of its element, also one that is gone", () => {
    expect(nodes.map(({ data }) => [data.end.label, data.home, data.missing])).toEqual([["World", undefined, false], ["GET /orders", "shop", false], ["orders-db", undefined, false], ["", undefined, true]]);
  });

  it("knows how every call travels, what it may do and whether saving creates it", () => {
    expect(edges.map(({ data }) => [data!.kind, data!.access, data!.connection !== undefined])).toEqual([["http", undefined, false], ["database", "read", true], ["event", undefined, false]]);
  });
});
