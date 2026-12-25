import { serviceKey } from "@/features/graph/model";
import { describe, expect, it } from "bun:test";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { ElementTypeName, FlowPalette } from "@core/schemas/flow";
import { allowedKeys, applyEdits, buildAccess, buildMatrix, buildTree, levelOf, partnersOf, selectionOf, type AccessState } from "./access";
import { buildDetail, linePath, traceLinks, type Detail } from "./detail";
import { layoutGraph, spread } from "@/features/graph/layout";
import { findLoose } from "@/features/graph/loose";
import { buildMap } from "./map";
import { buildEdges, buildGraph, buildLinks, collectFlows, findScope, isInFlow, linksOf, type Edge } from "@/features/graph/model";
import { orderColumns } from "@/features/graph/order";
import { boundsOf, bracketRoute, cardRoutes, sideRoute, type Box } from "@/features/graph/route";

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
    const none = { http: 0, rpc: 0, local: 0, tool: 0, event: 0 };
    expect(pairs.map((pair) => [pair.id, pair.counts, pair.eventsOnly, pair.main])).toEqual([
      ["web~shop", { ...none, http: 2 }, false, true],
      ["shop~billing", { ...none, event: 1 }, true, true],
      ["shop~mailer", { ...none, event: 1 }, true, true],
      ["billing~stripe", { ...none, tool: 1 }, false, true],
    ]);
    expect(nodes.flatMap((node) => ("alone" in node && node.alone ? [node.name] : []))).toEqual(["old-import"]);
    expect(nodes.filter((node) => node.kind === "tool")).toEqual([{ id: "stripe", kind: "tool", name: "Stripe", operations: 1, alone: false }]);
    const full = buildMap(graph, edges, links, new Set(["outside", "databases"]));
    expect(full.nodes.flatMap((node) => (node.kind === "satellite" ? [node.id] : [])).sort()).toEqual(["actor:world", "cronJob:nightly", "database:db"]);
  });

  it("puts an event between who sends and who receives it, also when nobody receives it", () => {
    const { nodes, pairs } = buildMap(graph, edges, links, new Set(["events"]));
    expect(nodes.flatMap((node) => (node.kind === "satellite" ? [node.id] : []))).toEqual(["event:placed", "event:unheard"]);
    const ofEvents = pairs.filter((pair) => pair.eventsOnly);
    expect(ofEvents.map((pair) => [pair.id, pair.forward.length, pair.main])).toEqual([["shop~event:placed", 1, false], ["event:placed~billing", 1, false], ["event:placed~mailer", 1, false], ["shop~event:unheard", 1, false]]);
  });
});

describe("what is not finished", () => {
  const more: FlowPalette = {
    ...palette,
    actors: [...palette.actors, { id: "signed", label: "Signed in" }, { id: "support", label: "Support" }],
    events: [...palette.events, { id: "nobody", label: "order.nobody" }, { id: "unsent", label: "order.unsent" }],
    databases: [...palette.databases, { id: "spare", label: "spare-db" }],
    tools: [...palette.tools, { id: "slack", label: "Slack" }],
  };
  const list = [...connections, connection(["event", "unsent"], ["function", "mail"])];
  const wide = buildGraph(more, workloads, list);
  const wideEdges = buildEdges(wide, list);
  const loose = findLoose(wide, wideEdges);

  it("names what nothing is connected to, and why, but not the actors every project has", () => {
    expect(Object.fromEntries(loose)).toEqual({
      "service:old": "service",
      "endpoint:orders": "endpoint",
      "event:unheard": "unheard",
      "event:unsent": "unsent",
      "event:nobody": "event",
      "cronJob:nightly": "cronJob",
      "database:spare": "database",
      "externalTool:slack": "externalTool",
      "actor:support": "actor",
    });
  });

  it("stands on the whole graph with its reason, and only there", () => {
    const layers = new Set(["outside", "events", "databases"] as const);
    const wideLinks = buildLinks(wide, wideEdges);
    const shown = (scope?: string) =>
      Object.fromEntries(buildMap(wide, wideEdges, wideLinks, layers, scope ? findScope(wide, scope) : undefined, loose).nodes.flatMap((node) => (node.kind === "satellite" ? [[node.id, node.loose]] : [])));
    expect(shown()).toEqual({
      "actor:world": undefined,
      "event:placed": undefined,
      "event:unheard": "unheard",
      "event:unsent": "unsent",
      "database:db": undefined,
      "actor:support": "actor",
      "cronJob:nightly": "cronJob",
      "event:nobody": "event",
      "database:spare": "database",
    });
    expect(Object.keys(shown("shop"))).not.toContain("actor:support");
  });
});

describe("order", () => {
  const crossings = (columns: string[][][], lines: [string, string][]) => {
    const rank = new Map(columns.flatMap((column) => column.flat().map((key, at) => [key, at] as const)));
    const columnOf = new Map(columns.flatMap((column, i) => column.flat().map((key) => [key, i] as const)));
    return lines.flatMap(([a, b], i) => lines.slice(i + 1).filter(([c, d]) => columnOf.get(a) === columnOf.get(c) && (rank.get(a)! - rank.get(c)!) * (rank.get(b)! - rank.get(d)!) < 0)).length;
  };

  it("uncrosses what need not cross, over all three columns, and keeps groups together", () => {
    const columns = [[["i1", "i2"], ["i3"]], [["a", "b", "c", "d"]], [["o1"], ["o2", "o3"]]];
    const lines: [string, string][] = [["i1", "d"], ["i2", "c"], ["i3", "a"], ["a", "o3"], ["b", "o2"], ["d", "o1"]];
    expect(crossings(columns, lines)).toBeGreaterThan(0);
    const ordered = orderColumns(columns, lines);
    expect(crossings(ordered, lines)).toBe(0);
    expect(ordered.map((column) => column.map((group) => [...group].sort().join()).sort())).toEqual([["i1,i2", "i3"], ["a,b,c,d"], ["o1", "o2,o3"]]);
  });

  it("leaves the order alone when nothing crosses, and moves callers next to what they call inside", () => {
    expect(orderColumns([[["a", "b", "c"]], [["x", "y"]]], [["a", "x"], ["c", "y"]])).toEqual([[["a", "b", "c"]], [["x", "y"]]]);
    expect(orderColumns([[["a", "b", "c", "d"]]], [], [["a", "d"]])[0]![0]!.join("")).toMatch(/ad|da/);
  });
});

describe("routes", () => {
  const box = (x: number, y: number): Box => ({ x, y, w: 100, h: 40 });

  it("leaves over the side that faces the other box, wherever that stands", () => {
    expect(sideRoute(box(0, 0), 20, box(300, 100), 120)).toMatch(/^M100,20 .* 300,120$/);
    expect(sideRoute(box(300, 0), 20, box(0, 100), 120)).toMatch(/^M300,20 .* 100,120$/);
    expect(sideRoute(box(0, 0), 20, box(10, 100), 120)).toMatch(/^M100,20 .* 110,120$/);
    const below = cardRoutes(new Map([["a", box(0, 0)], ["b", box(20, 200)]]), [{ id: "ab", a: "a", b: "b" }]).get("ab")!;
    expect(below.path).toMatch(/^M50,40 .* 70,200$/);
    expect(below.label).toEqual({ x: 60, y: 120 });
  });

  it("spreads the lines of one side in the order of where they go", () => {
    const routes = cardRoutes(new Map([["a", box(0, 100)], ["up", box(300, 0)], ["down", box(300, 200)]]), [{ id: "down", a: "a", b: "down" }, { id: "up", a: "a", b: "up" }]);
    const start = (id: string) => Number(/^M100,([\d.]+)/.exec(routes.get(id)!.path)![1]);
    expect(start("up")).toBeLessThan(start("down"));
  });

  it("runs straight into the arrow head of a call that stays inside", () => {
    expect(bracketRoute(50, 10, 100, 20)).toBe("M50,10 L37,10 Q30,10 30,17 L30,93 Q30,100 37,100 L50,100");
    expect(bracketRoute(50, 100, 10, 20)).toBe("M50,100 L37,100 Q30,100 30,93 L30,17 Q30,10 37,10 L50,10");
  });

  it("knows the space boxes take", () => {
    expect(boundsOf([box(-50, 10), box(100, 60)])).toEqual({ x: -50, y: 10, width: 250, height: 90 });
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

const scope = (id: string) => findScope(graph, id)!;

describe("one step deeper", () => {
  it("opens a workload by its services, and one of a single service as that service", () => {
    expect(scope("shop")).toMatchObject({ kind: "workload", name: "shop", inside: "shop" });
    expect(scope("orders")).toMatchObject({ kind: "service", name: "orders-api", above: [{ id: "shop", name: "shop" }] });
    expect(scope("billing")).toMatchObject({ kind: "service", name: "billing-api" });
    expect(scope("billing").above).toEqual([]);
    expect(scope("stripe")).toMatchObject({ kind: "tool", name: "Stripe" });
    expect(findScope(graph, "deleted")).toBeUndefined();
  });

  it("opens an element by its key, below its service or tool", () => {
    expect(scope("function:validate")).toMatchObject({ kind: "element", name: "Validate cart", above: [{ id: "shop", name: "shop" }, { id: "orders", name: "orders-api" }] });
    expect(scope("externalTool:stripe#refund")).toMatchObject({ kind: "element", name: "refund", above: [{ id: "stripe", name: "Stripe" }] });
    expect(scope("event:placed")).toMatchObject({ kind: "element", name: "order.placed", above: [] });
    expect(findScope(graph, "endpoint:missing")).toBeUndefined();
  });

  it("draws an element with who calls it and what it calls, and an event with who sends and who receives it", () => {
    const drawn = (id: string) => buildMap(graph, edges, links, new Set(), scope(id)).pairs.map((pair) => pair.id).sort();
    expect(drawn("endpoint:checkout")).toEqual(["endpoint:cart~endpoint:checkout", "endpoint:checkout~database:db", "endpoint:checkout~event:placed", "endpoint:checkout~function:validate", "event:placed~function:charge", "event:placed~function:mail"]);
    expect(drawn("event:placed")).toEqual(["endpoint:checkout~event:placed", "event:placed~function:charge", "event:placed~function:mail"]);
    // Of an event it receives: who sends it, not who else hears it.
    expect(drawn("function:mail")).toEqual(["endpoint:checkout~event:placed", "event:placed~function:mail"]);
    expect(buildMap(graph, edges, links, new Set(), scope("externalTool:stripe#refund")).nodes).toMatchObject([{ kind: "element", home: "billing-api", own: false }, { kind: "element", home: "Stripe", own: true }]);
  });

  it("draws the services of a workload with only what they talk to around them", () => {
    const { nodes, pairs } = buildMap(graph, edges, links, new Set(), scope("shop"));
    expect(nodes.map((node) => [node.kind, node.id])).toEqual([["service", "orders"], ["service", "catalog"], ["workload", "billing"], ["workload", "mailer"], ["workload", "web"]]);
    expect(pairs.map((pair) => pair.id).sort()).toEqual(["orders~billing", "orders~catalog", "orders~mailer", "web~catalog", "web~orders"]);
    expect(pairs.find((pair) => pair.id === "orders~catalog")!.counts).toEqual({ http: 0, rpc: 0, local: 1, tool: 0, event: 0 });
  });

  it("lists the flows of what is open and what they draw there", () => {
    expect(collectFlows(linksOf(graph, links, scope("shop")))).toEqual([{ id: "f", name: "Checkout", connections: 9 }]);
    expect(links.filter((link) => !isInFlow(link, "f")).map((link) => link.to.ref.id)).toEqual(["products"]);
  });
});

describe("one service", () => {
  const rowsOf = (detail: Detail) => detail.boxes.flatMap((box) => box.rows);
  const rows = (detail: Detail, side: string) => rowsOf(detail).filter((row) => row.side === side).map((row) => [row.end.label, row.far.map((end) => end.label)]);

  it("lists who calls in, its own elements and what it uses, also the other services of its workload", () => {
    const detail = buildDetail(graph, links, scope("orders"));
    expect(rows(detail, "in")).toEqual([["GET /cart", []]]);
    expect(rows(detail, "own").map(([label]) => label).sort()).toEqual(["GET /orders", "POST /checkout", "Validate cart"]);
    expect(rows(detail, "out").map(([label]) => label).sort()).toEqual(["Price items", "order.lost", "order.placed", "orders-db"]);
    expect(detail.boxes.find((box) => "nodeId" in box.head && box.head.nodeId === "catalog")).toMatchObject({ side: "out", head: { name: "catalog-api" } });
    expect(detail.boxes.some((box) => box.fold)).toBe(false);
    const boxes = new Map(detail.boxes.map((box) => [box.key, box]));
    expect(detail.lines.every((line) => !/NaN|undefined/.test(linePath(line, boxes)))).toBe(true);
  });

  it("gives an event a row of its own that names who sends or receives it", () => {
    const detail = buildDetail(graph, links, scope("orders"));
    expect(detail.boxes.find((box) => box.head.type === "event")!.rows.map((row) => [row.end.label, row.far.map((end) => end.label)])).toEqual(expect.arrayContaining([["order.placed", ["Charge", "Send mail"]], ["order.lost", []]]));
    expect(detail.lines.filter((line) => line.to.row === "out event:placed")).toMatchObject([{ kind: "event", from: { row: "endpoint:checkout" } }]);
    expect(rows(buildDetail(graph, links, scope("mailer")), "in")).toEqual([["order.placed", ["POST /checkout"]]]);
  });

  it("keeps calls inside in lanes that do not run over each other", () => {
    const calls: [string, string][] = [["cart", "checkout"], ["checkout", "orders"], ["orders", "cart"], ["products", "products"]];
    const one = { ...palette, endpoints: palette.endpoints.map((entry) => ({ ...entry, serviceId: "web" })) };
    const own = calls.map(([from, to]) => connection(["endpoint", from], ["endpoint", to]));
    const busy = buildGraph(one, [], own);
    const detail = buildDetail(busy, buildLinks(busy, buildEdges(busy, own)), findScope(busy, "web")!);
    const spans = detail.lines.map((line) => ({ reach: line.reach!, from: Math.min(line.from.y, line.to.y), to: Math.max(line.from.y, line.to.y) }));
    expect(spans).toHaveLength(4);
    expect(spans.flatMap((a, i) => spans.slice(i + 1).filter((b) => a.reach === b.reach && a.from < b.to && b.from < a.to))).toEqual([]);
    expect(Math.max(...spans.map((span) => span.reach))).toBeLessThan(detail.boxes[0]!.gutter);
  });

  it("opens an external tool like a service: its operations in the middle, who calls them on the left", () => {
    const detail = buildDetail(graph, links, scope("stripe"));
    expect(rowsOf(detail).map((row) => [row.side, row.end.label])).toEqual([["in", "Charge"], ["own", "Stripe · refund"]]);
    expect(detail.boxes.map((box) => [box.side, box.head.type, "name" in box.head ? box.head.name : ""])).toEqual([["in", "service", "billing-api"], ["own", "externalTool", "Stripe"]]);
    expect(detail.lines).toHaveLength(1);
    // From the other side the tool is a card of its own that leads to it.
    expect(buildDetail(graph, links, scope("billing")).boxes.find((box) => box.side === "out")).toMatchObject({ head: { type: "externalTool", name: "Stripe", nodeId: "stripe" } });
  });

  it("folds what is not used into one row that opens", () => {
    const more = buildGraph({ ...palette, endpoints: [...palette.endpoints, ...["a", "b", "c", "d"].map((id) => element(id, `GET /${id}`, "orders"))] }, workloads, connections);
    const open = findScope(more, "orders")!;
    const folded = buildDetail(more, links, open);
    expect(folded.boxes.find((box) => box.side === "own")!.fold).toMatchObject({ count: 4, open: false });
    expect(rows(folded, "own")).toHaveLength(3);
    const unfolded = buildDetail(more, links, open, true);
    expect(rows(unfolded, "own")).toHaveLength(7);
    const ownHeight = (detail: typeof folded) => detail.boxes.find((box) => box.side === "own")!.h;
    expect(ownHeight(unfolded)).toBeGreaterThan(ownHeight(folded));
  });

  it("lights what calls an element and everything that follows from it inside the service", () => {
    const lit = traceLinks(graph, links, scope("orders"), "endpoint:checkout");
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

  it("offers the kinds that something new may have at the other side", () => {
    const partners = (by: "caller" | "receiver", key: string) => partnersOf(by, selectionOf(graph, key)!).sort();
    expect(partners("caller", "service:web")).toEqual(["database", "endpoint", "event", "externalTool", "function"]);
    expect(partners("caller", "cronJob:nightly")).toEqual(["function"]);
    expect(partners("receiver", "database:db")).toEqual(["endpoint", "function"]);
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
