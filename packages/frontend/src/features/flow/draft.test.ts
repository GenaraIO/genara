import { beforeEach, describe, expect, it } from "bun:test";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { ElementTypeName, FlowPalette } from "@core/schemas/flow";
import { buildEdges, buildGraph } from "@/features/graph/model";
import { canPartner, endsOfNode, pairsBetween, partnerGroups } from "@/features/graph/partners";
import { isEmptyDraft, useFlowDraftStore, type FlowDraft } from "@/store/flowDraftStore";
import { refKey, type ElementRef } from "@genara-io/model";
import type { FlowCanvasBody } from "./doc";
import { canvasOfSeed, graphOfCanvas, planAdd, planSeed, seedOfEdges, seedOfNode, withStep } from "./seed";
import { suggestFlowName } from "./suggestName";

const element = (id: string, label: string, serviceId: string) => ({ id, label, serviceId, detail: serviceId });
const palette: FlowPalette = {
  endpoints: [element("create", "POST /", "orders"), element("read", "GET /:orderId", "orders"), element("status", "PATCH /:orderId/status", "orders"), element("cancel", "POST /orders/:id/cancel", "orders"), element("list", "GET /api/v1/invoice-lines", "billing")],
  functions: [element("charge", "chargeCard", "billing")],
  events: [{ id: "placed", label: "order.placed" }],
  cronJobs: [{ id: "nightly", label: "Nightly" }],
  databases: [{ id: "db", label: "orders-db" }],
  tools: [{ id: "stripe", label: "Stripe" }],
  actors: [{ id: "world", label: "World" }],
  services: [{ id: "orders", name: "orders" }, { id: "billing", name: "billing" }],
};
const ref = (type: ElementTypeName, id: string) => ({ type, id }) as ElementRef;
const connection = (from: ElementRef, to: ElementRef, flows: ConnectionResponse["flows"] = []): ConnectionResponse => ({ id: `cn_${from.id}_${to.id}`, from: { ...from, label: from.id }, to: { ...to, label: to.id }, flows, createdAt: "", updatedAt: "" }) as ConnectionResponse;
const connections = [connection(ref("actor", "world"), ref("endpoint", "create"), [{ id: "f", name: "Checkout" }]), connection(ref("endpoint", "create"), ref("database", "db")), connection(ref("endpoint", "list"), ref("function", "charge"))];
const graph = buildGraph(palette, [], connections);
const edges = buildEdges(graph, connections);
const end = (key: string) => graph.ends.get(key)!;
const keysOf = (canvas: FlowCanvasBody) => Object.values(canvas.nodes).map((node) => refKey(node.ref)).sort();

describe("what can be connected", () => {
  it("offers only what a connection may lead to, or come from", () => {
    const types = (key: string, way: "in" | "out") => [...new Set(partnerGroups(graph, edges, { anchor: { ends: [end(key)], way } }).flatMap((group) => group.partners.map((partner) => partner.end.type)))].sort();
    expect(types("database:db", "out")).toEqual([]);
    expect(types("database:db", "in")).toEqual(["endpoint", "function"]);
    expect(types("cronJob:nightly", "out")).toEqual(["function"]);
    expect(canPartner({ ends: [end("actor:world")], way: "out" }, end("database:db"))).toBe(false);
    expect(canPartner({ ends: [end("endpoint:create")], way: "out" }, end("endpoint:create"))).toBe(false);
  });

  it("puts first what it already talks to, or leaves it out", () => {
    const anchor = { ends: [end("endpoint:create")], way: "out" as const };
    expect(partnerGroups(graph, edges, { anchor })[0]).toMatchObject({ id: "database", partners: [{ connected: true }] });
    expect(partnerGroups(graph, edges, { anchor, onlyNew: true }).map((group) => group.id)).not.toContain("database");
  });

  it("finds by service, and an operation of a tool nobody uses yet", () => {
    expect(partnerGroups(graph, edges, { query: "billing" })).toMatchObject([{ id: "billing", partners: [{}, {}] }]);
    expect(partnerGroups(graph, edges, { query: "stripe:charge" }).flatMap((group) => group.partners.map((partner) => partner.end.ref))).toEqual([{ type: "externalTool", id: "stripe", endpointKey: "charge" }] as ElementRef[]);
  });

  it("connects two groups in every pair that is allowed", () => {
    expect(pairsBetween(endsOfNode(graph, "billing"), endsOfNode(graph, "orders"))).toHaveLength(2 * 4);
    expect(pairsBetween(endsOfNode(graph, "database:db"), endsOfNode(graph, "orders"))).toHaveLength(0);
  });
});

describe("what a flow starts with", () => {
  it("holds every element of a service and all its connections", () => {
    const canvas = canvasOfSeed(seedOfNode(graph, edges, { id: "orders" }));
    expect(keysOf(canvas)).toEqual(["actor:world", "database:db", "endpoint:cancel", "endpoint:create", "endpoint:read", "endpoint:status"]);
    expect(Object.values(canvas.edges)).toHaveLength(2);
    const places = Object.values(canvas.nodes).map(({ position }) => `${position!.x},${position!.y}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it("draws nothing twice when it is brought onto the same canvas again", () => {
    const seed = seedOfEdges(edges);
    const canvas = canvasOfSeed(seed);
    expect(planSeed(graphOfCanvas(canvas), seed)).toEqual({ nodes: [], edges: [] });
  });
});

describe("adding to a canvas", () => {
  const canvas = canvasOfSeed({ refs: [ref("endpoint", "create")], pairs: [] });
  const node = Object.keys(canvas.nodes)[0]!;

  it("connects with the card it was asked from, and reuses what stands there", () => {
    const step = planAdd(graphOfCanvas(canvas), [ref("database", "db"), ref("event", "placed")], { anchor: { nodes: [node], way: "out" }, connections: edges });
    expect(step.edges.map((edge) => edge.fromNode)).toEqual([node, node]);
    const more = planAdd(graphOfCanvas(withStep(canvas, step)), [ref("database", "db")], { anchor: { nodes: [node], way: "out" }, connections: edges });
    expect(more.nodes).toEqual([]);
    expect(more.edges).toEqual([{ fromNode: node, toNode: step.nodes[0]!.key }]);
  });

  it("connects every chosen card, and only pairs that are allowed", () => {
    const more = canvasOfSeed({ refs: [ref("endpoint", "create"), ref("endpoint", "read"), ref("event", "placed")], pairs: [] });
    const nodes = Object.keys(more.nodes);
    const { nodes: added, edges: drawn } = planAdd(graphOfCanvas(more), [ref("actor", "world"), ref("database", "db")], { anchor: { nodes, way: "in" }, connections: edges });
    expect(added).toHaveLength(2);
    expect(drawn.map((edge) => [edge.fromNode === added[0]!.key, more.nodes[edge.toNode]!.ref.id])).toEqual([[true, "create"], [true, "read"]]);
  });

  it("draws the connections there are, and none that are not", () => {
    const step = planAdd(graphOfCanvas(canvas), [ref("database", "db"), ref("event", "placed")], { connections: edges });
    expect(step.nodes).toHaveLength(2);
    expect(step.edges).toEqual([{ fromNode: node, toNode: step.nodes[0]!.key }]);
  });
});

describe("the suggested name", () => {
  const nameOf = (type: ElementTypeName, id: string, taken: string[] = [], about?: string) => suggestFlowName(graphOfCanvas(canvasOfSeed({ refs: [ref(type, id)], pairs: [] })), graph, taken, about);

  it("says what the first endpoint or function does", () => {
    expect(nameOf("endpoint", "create")).toBe("Create order");
    expect(nameOf("endpoint", "read")).toBe("Get order");
    expect(nameOf("endpoint", "status")).toBe("Update order status");
    expect(nameOf("endpoint", "cancel")).toBe("Cancel order");
    expect(nameOf("endpoint", "list")).toBe("List invoice lines");
    expect(nameOf("function", "charge")).toBe("Charge card");
    // Not the person who calls it.
    expect(suggestFlowName(graphOfCanvas(canvasOfSeed(seedOfEdges(edges.slice(0, 1)))), graph, [])).toBe("Create order");
  });

  it("is one no other flow has", () => {
    expect(nameOf("endpoint", "create", ["create order"])).toBe("Create order (orders)");
    expect(nameOf("endpoint", "create", ["Create order", "Create order (orders)"])).toBe("Create order (orders) 2");
    expect(nameOf("endpoint", "create", ["Shop"], "shop")).toBe("Shop 2");
    expect(suggestFlowName({ nodes: [], edges: [] }, graph, ["New flow"])).toBe("New flow 2");
  });
});

describe("drafts", () => {
  const draft = (id: string, rest: Partial<FlowDraft> = {}): FlowDraft => ({ id, projectId: "p", description: "", canvas: { nodes: {}, edges: {} }, ...rest });
  beforeEach(() => useFlowDraftStore.setState({ drafts: {}, seeds: {} }));

  it("forgets one that was left empty when the next is started", () => {
    const { start, change, drop } = useFlowDraftStore.getState();
    start(draft("a"));
    start(draft("b"));
    change("b", { name: "Refund" });
    start(draft("c"));
    expect(Object.keys(useFlowDraftStore.getState().drafts)).toEqual(["b", "c"]);
    expect(isEmptyDraft(useFlowDraftStore.getState().drafts.b!)).toBe(false);
    drop("b");
    change("b", { name: "gone" });
    expect(Object.keys(useFlowDraftStore.getState().drafts)).toEqual(["c"]);
  });
});
