import { describe, expect, it } from "bun:test";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { ElementTypeName, FlowPalette } from "@core/schemas/flow";
import { allowedKeys, applyEdits, buildAccess, buildMatrix, buildTree, levelOf, selectionOf, serviceKey, type AccessState } from "./access";
import { buildDetail, traceLinks } from "./detail";
import { layoutGraph, spread } from "./layout";
import { buildMap } from "./map";
import { buildEdges, buildGraph, buildLinks, type Edge } from "./model";

const element = (id: string, label: string, serviceId: string) => ({ id, label, serviceId, detail: serviceId });
const palette: FlowPalette = {
  endpoints: [element("cart", "GET /cart", "web"), element("checkout", "POST /checkout", "orders"), element("orders", "GET /orders", "orders"), element("products", "GET /products", "catalog")],
  functions: [element("validate", "Validate cart", "orders"), element("price", "Price items", "catalog"), element("charge", "Charge", "billing"), element("mail", "Send mail", "mailer")],
  events: [{ id: "placed", label: "order.placed" }, { id: "unheard", label: "order.lost" }],
  cronJobs: [{ id: "nightly", label: "Nightly" }],
  databases: [{ id: "db", label: "orders-db" }],
  tools: [{ id: "stripe", label: "Stripe" }],
  actors: [{ id: "world", label: "World" }],
  services: [{ id: "web", name: "web" }, { id: "orders", name: "orders-api" }, { id: "catalog", name: "catalog-api" }, { id: "billing", name: "billing-api" }, { id: "mailer", name: "mailer" }, { id: "old", name: "old-import" }],
};
const workloads = [{ id: "shop", name: "shop", serviceIds: ["orders", "catalog", "deleted"] }];

const connection = (from: [ElementTypeName, string, string?], to: [ElementTypeName, string, string?], extra: Partial<ConnectionResponse> = {}): ConnectionResponse => {
  const end = ([type, id, endpointKey]: [ElementTypeName, string, string?]) => ({ type, id, label: id, ...(endpointKey ? { endpointKey } : {}) });
  return { id: `cn_${from[1]}_${to[1]}`, from: end(from), to: end(to), flows: [{ id: "f", name: "Checkout" }], createdAt: "", updatedAt: "", ...extra };
};
const connections: ConnectionResponse[] = [
  connection(["actor", "world"], ["endpoint", "cart"]),
  connection(["endpoint", "cart"], ["endpoint", "checkout"]),
  connection(["endpoint", "cart"], ["endpoint", "products"], { flows: [] }),
  connection(["endpoint", "checkout"], ["function", "validate"]),
  connection(["function", "validate"], ["function", "price"]),
  connection(["endpoint", "checkout"], ["event", "placed"]),
  connection(["endpoint", "orders"], ["event", "unheard"]),
  connection(["event", "placed"], ["function", "charge"]),
  connection(["event", "placed"], ["function", "mail"]),
  connection(["function", "charge"], ["externalTool", "stripe", "refund"]),
  connection(["endpoint", "checkout"], ["database", "db"], { access: "readwrite" }),
  connection(["endpoint", "orders"], ["database", "db"], { access: "read" }),
  connection(["endpoint", "orders"], ["endpoint", "missing"]),
];
const graph = buildGraph(palette, workloads, connections);
const edges = buildEdges(graph, connections);
const links = buildLinks(graph, edges);
const state = (edits: AccessState["edits"] = {}): AccessState => ({ saved: new Map(edges.map((edge): [string, Edge] => [edge.key, edge])), edits });
const all = { query: "", type: "all", onlyAllowed: false, onlyUnflowed: false } as const;

describe("graph", () => {
  it("groups services into workloads, a service in none is its own, and leaves out a connection whose end is gone", () => {
    expect(graph.workloads.map((workload) => [workload.id, workload.services.map((service) => service.id)])).toEqual([["billing", ["billing"]], ["mailer", ["mailer"]], ["old", ["old"]], ["shop", ["orders", "catalog"]], ["web", ["web"]]]);
    expect(edges).toHaveLength(connections.length - 1);
    expect(graph.toolOperations.map((end) => end.label)).toEqual(["Stripe · refund"]);
  });

  it("derives how a call travels from its ends and their workloads", () => {
    const kind = (from: string, to: string) => links.find((link) => link.from.ref.id === from && link.to.ref.id === to)?.kind;
    expect(kind("cart", "checkout")).toBe("http");
    expect(kind("validate", "price")).toBe("local");
    expect(kind("checkout", "charge")).toBe("event");
    expect(kind("charge", "stripe")).toBe("tool");
    expect(kind("orders", "db")).toBe("database");
    // An event nobody receives keeps its connection visible.
    expect(kind("orders", "unheard")).toBe("event");
  });

  it("draws one line per pair of workloads or tools and counts an event once", () => {
    const { nodes, pairs } = buildMap(graph, edges, links, new Set());
    const none = { http: 0, rpc: 0, tool: 0, event: 0 };
    expect(pairs.map((pair) => [pair.id, pair.counts, pair.eventsOnly, pair.main])).toEqual([
      ["web~shop", { ...none, http: 2 }, false, true],
      ["shop~billing", { ...none, event: 1 }, true, true],
      ["shop~mailer", { ...none, event: 1 }, true, true],
      ["billing~stripe", { ...none, tool: 1 }, false, true],
    ]);
    expect(nodes.flatMap((node) => (node.kind !== "satellite" && node.alone ? [node.name] : []))).toEqual(["old-import"]);
    expect(nodes.filter((node) => node.kind === "tool")).toEqual([{ id: "stripe", kind: "tool", name: "Stripe", operations: 1, alone: false }]);
    const full = buildMap(graph, edges, links, new Set(["outside", "databases"]));
    expect(full.nodes.flatMap((node) => (node.kind === "satellite" ? [node.id] : [])).sort()).toEqual(["actor:world", "database:db"]);
  });
});

describe("layout", () => {
  const box = (id: string) => ({ id, w: 170, h: 62 });
  const overlaps = (nodes: ReturnType<typeof box>[], positions: Map<string, { x: number; y: number }>) =>
    nodes.flatMap((a, i) => nodes.slice(i + 1).filter((b) => {
      const [p, q] = [positions.get(a.id)!, positions.get(b.id)!];
      return p.x < q.x + b.w && q.x < p.x + a.w && p.y < q.y + b.h && q.y < p.y + a.h;
    }).map((b) => [a.id, b.id]));

  it("puts callers left of what they call, also with a cycle, and keeps an unconnected card", () => {
    const nodes = ["a", "b", "c", "alone"].map(box);
    const { positions, routes } = layoutGraph(nodes, [{ id: "ab", a: "a", b: "b" }, { id: "bc", a: "b", b: "c" }, { id: "cb", a: "c", b: "b" }, { id: "ac", a: "a", b: "c" }]);
    expect(positions.get("a")!.x).toBeLessThan(positions.get("b")!.x);
    expect(positions.get("b")!.x).toBeLessThan(positions.get("c")!.x);
    expect(positions.size).toBe(4);
    expect(routes.size).toBe(4);
    expect(overlaps(nodes, positions)).toEqual([]);
  });

  it("lays out a large project without cards on top of each other", () => {
    const nodes = Array.from({ length: 80 }, (_, i) => box(`n${i}`));
    const pairs = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, a: `n${(i * 7) % 60}`, b: `n${(i * 13 + 5) % 60}` })).filter((edge) => edge.a !== edge.b);
    const start = performance.now();
    const { positions, routes } = layoutGraph(nodes, pairs);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(routes.size).toBe(pairs.length);
    expect([...positions.values()].every((at) => Number.isFinite(at.x) && Number.isFinite(at.y))).toBe(true);
    expect(overlaps(nodes, positions)).toEqual([]);
  });

  it("moves two columns apart until the sign on their line fits between them", () => {
    const { positions } = layoutGraph(["a", "b"].map(box), [{ id: "ab", a: "a", b: "b", label: 300 }]);
    expect(positions.get("b")!.x - (positions.get("a")!.x + 170)).toBeGreaterThan(300);
  });

  it("keeps the order and the distances when it moves places apart", () => {
    expect(spread([10, 10, 100], [20, 20])).toEqual([0, 20, 100]);
  });
});

describe("one workload", () => {
  it("lists who calls in, its own elements and what it uses, and draws a line for each", () => {
    const detail = buildDetail(graph, links, "shop", 1200);
    const rows = (side: string) => detail.rows.filter((row) => row.side === side).map((row) => [row.end.label, row.far.map((end) => end.label)]);
    expect(rows("in")).toEqual([["GET /cart", []]]);
    expect(rows("out")).toEqual([["order.placed", ["Charge"]], ["order.placed", ["Send mail"]], ["orders-db", []], ["order.lost", []]]);
    expect(rows("own")).toHaveLength(5);
    expect(detail.lines.every((line) => !line.path.includes("NaN"))).toBe(true);
  });

  it("opens an external tool like a workload: its operations in the middle, who calls them on the left", () => {
    const { rows, boxes, lines } = buildDetail(graph, links, "stripe", 1200);
    expect(rows.map((row) => [row.side, row.end.label])).toEqual([["in", "Charge"], ["own", "Stripe · refund"]]);
    expect(boxes.map((box) => [box.side, box.type, "name" in box ? box.name : ""])).toEqual([["in", "service", "billing-api"], ["own", "externalTool", "Stripe"]]);
    expect(lines).toHaveLength(1);
    // From the other side the tool is a card of its own that leads to it.
    expect(buildDetail(graph, links, "billing", 1200).boxes.find((box) => box.side === "out")).toMatchObject({ type: "externalTool", name: "Stripe", nodeId: "stripe" });
  });

  it("lights what calls an element and everything that follows from it", () => {
    const lit = traceLinks(graph, links, "shop", "endpoint:checkout");
    expect([...lit].map((link) => `${link.from.ref.id}>${link.to.ref.id}`).sort()).toEqual(["cart>checkout", "checkout>charge", "checkout>db", "checkout>mail", "checkout>validate", "validate>price"]);
  });
});

describe("access", () => {
  const cart = selectionOf(graph, "endpoint:cart")!;
  const orders = selectionOf(graph, serviceKey("orders"))!;

  it("lists every kind a caller can use, what is allowed first", () => {
    const { groups, allowed, types } = buildAccess(graph, state(), "caller", cart, all);
    expect(allowed).toBe(2);
    expect([...types.keys()].sort()).toEqual(["database", "endpoint", "event", "externalTool", "function"]);
    expect(groups.slice(0, 2).map((group) => group.service?.name).sort()).toEqual(["catalog-api", "orders-api"]);
  });

  it("adds up a service and names its elements", () => {
    const { groups } = buildAccess(graph, state(), "caller", orders, { ...all, type: "database" });
    expect(groups[0]!.rows[0]).toMatchObject({ level: "readwrite", unflowed: false, fresh: false });
    expect(groups[0]!.rows[0]!.allowed.map((end) => end.label)).toEqual(["POST /checkout", "GET /orders"]);
  });

  it("knows who may start an element, by receiver", () => {
    const { groups } = buildAccess(graph, state(), "receiver", selectionOf(graph, "function:charge")!, { ...all, onlyAllowed: true });
    expect(groups.map((group) => [group.type, group.rows.map((row) => row.other.label)])).toEqual([["event", ["order.placed"]]]);
  });

  it("collects edits, drops one that is back at the saved level, and keeps the order while ticking", () => {
    const key = "endpoint:orders>database:db";
    const raised = applyEdits(state(), { [key]: "readwrite", "endpoint:cart>function:price": "on", "endpoint:cart>endpoint:checkout": "" });
    expect(Object.keys(raised)).toHaveLength(3);
    expect(levelOf(state(raised), key)).toBe("readwrite");
    expect(applyEdits(state(raised), { [key]: "read" })[key]).toBeUndefined();
    expect(allowedKeys(state(raised))).toHaveLength(edges.length);
    const before = buildAccess(graph, state(), "caller", cart, all).groups.map((group) => group.id);
    expect(buildAccess(graph, state(raised), "caller", cart, all).groups.map((group) => group.id)).toEqual(before);
  });

  it("limits both lists to what is in no flow", () => {
    const tree = buildTree(graph, state(), "caller", { query: "", onlyUnflowed: true });
    expect(tree.flatMap((section) => section.rows.map((row) => [row.key, row.count]))).toEqual([["service:web", 1]]);
    expect(buildAccess(graph, state(), "caller", cart, { ...all, onlyUnflowed: true }).groups.flatMap((group) => group.rows.map((row) => row.other.label))).toEqual(["GET /products"]);
  });

  it("fills the matrix by service, database level and flow warning", () => {
    const matrix = buildMatrix(graph, state(), new Set(["orders"]));
    const cell = (row: string, column: string) => matrix.cellOf(matrix.rows.find((entry) => entry.key === row)!, matrix.columns.find((entry) => entry.id === column)!);
    expect(cell("service:web", "service:catalog")).toEqual({ count: 1, kind: "http", level: "on", unflowed: true });
    expect(cell("service:orders", "database:db")).toMatchObject({ count: 2, level: "readwrite" });
    expect(cell("endpoint:orders", "database:db")).toMatchObject({ count: 1, level: "read" });
    expect(cell("service:billing", "externalTool:stripe")).toMatchObject({ count: 1, kind: "tool" });
    const event = matrix.rows.find((entry) => entry.key === "event:placed")!;
    expect(matrix.possible(event, matrix.columns.find((entry) => entry.type === "database")!)).toBe(false);
  });
});
