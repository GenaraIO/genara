import type { UnfinishedReason } from "@genara-io/model";
import { isBuiltIn, type LooseEnds } from "@/features/graph/loose";
import { homeLookup, linksOf, nodeLookup, splitEvents, type Edge, type End, type Graph, type Link, type Scope, type ServiceNode } from "@/features/graph/model";

export type Layer = "outside" | "events" | "databases";

export type MapNode =
  | { id: string; kind: "workload"; name: string; services: string[]; endpoints: number; functions: number; alone: boolean }
  | { id: string; kind: "service"; name: string; endpoints: number; functions: number; alone: boolean }
  | { id: string; kind: "tool"; name: string; operations: number; alone: boolean }
  | { id: string; kind: "satellite"; end: End; loose?: UnfinishedReason }
  /** One element as a card: the service or tool it belongs to, and with the database it talks to, or is, what it may do there. */
  | { id: string; kind: "element"; end: End; home?: string; own: boolean; access?: "read" | "readwrite"; loose?: UnfinishedReason };

/** One line between two nodes, whatever talks over it; `forward` is a to b, `back` is b to a. */
export type MapPair = {
  id: string;
  a: string;
  b: string;
  forward: Link[];
  back: Link[];
  links: Link[];
  /** No end is an actor, job, event or database: only these lines stand out and carry a label. */
  main: boolean;
  eventsOnly: boolean;
  counts: { http: number; rpc: number; tool: number; local: number; event: number };
};

/** The picture, and the calls that stay inside one of its nodes. */
export type GraphMap = { nodes: MapNode[]; pairs: MapPair[]; inner: ReadonlyMap<string, Link[]> };

const LAYER_OF: Partial<Record<End["type"], Layer>> = { actor: "outside", cronJob: "outside", event: "events", database: "databases" };

const NOTHING_LOOSE: LooseEnds = new Map();

/** Events are counted once each, however many send or receive them. */
const countLinks = (links: Link[]): MapPair["counts"] => ({
  http: links.filter((link) => link.kind === "http").length,
  rpc: links.filter((link) => link.kind === "rpc").length,
  tool: links.filter((link) => link.kind === "tool").length,
  local: links.filter((link) => link.kind === "local").length,
  event: new Set(links.flatMap((link) => (link.via ? [link.via.key] : []))).size,
});

const countElements = (services: ServiceNode[]) => {
  const elements = services.flatMap((service) => service.elements);
  const endpoints = elements.filter((end) => end.type === "endpoint").length;
  return { endpoints, functions: elements.length - endpoints };
};

/** One line per pair of nodes; a link with an end that has no node is left out. */
function pairUp(links: Link[], nodeOf: (end: End) => string | undefined, isMain: (id: string) => boolean): Pick<GraphMap, "pairs" | "inner"> {
  const pairs = new Map<string, MapPair>();
  const inner = new Map<string, Link[]>();
  for (const link of links) {
    const a = nodeOf(link.from);
    const b = nodeOf(link.to);
    if (a === undefined || b === undefined) continue;
    if (a === b) {
      inner.set(a, [...(inner.get(a) ?? []), link]);
      continue;
    }
    const turned = pairs.get(`${b}~${a}`);
    const pair = turned ?? pairs.get(`${a}~${b}`) ?? { id: `${a}~${b}`, a, b, forward: [], back: [], links: [], main: isMain(a) && isMain(b), eventsOnly: false, counts: countLinks([]) };
    (turned ? pair.back : pair.forward).push(link);
    pair.links.push(link);
    pairs.set(pair.id, pair);
  }
  for (const pair of pairs.values()) {
    pair.eventsOnly = pair.links.every((link) => link.kind === "event");
    pair.counts = countLinks(pair.links);
  }
  return { pairs: [...pairs.values()], inner };
}

/** An element with what calls it and what it calls; through an event also who sends or receives it. */
function buildElementMap(graph: Graph, links: Link[], open: Scope & { kind: "element" }, loose: LooseEnds): GraphMap {
  const drawn = splitEvents(linksOf(graph, links, open));
  const ends = new Map([open.element, ...drawn.flatMap((link) => [link.from, link.to])].map((end) => [end.key, end]));
  const homeOf = homeLookup(graph);
  const accessOf = new Map(drawn.flatMap((link) => link.edges.flatMap((edge) => (edge.access ? [[(edge.from.key === open.id ? edge.to : edge.from).key, edge.access] as const] : []))));
  const nodes = [...ends.values()].map((end) => ({ id: end.key, kind: "element" as const, end, home: homeOf(end), own: end.key === open.id, access: accessOf.get(end.key), loose: loose.get(end.key) }));
  return {
    // What belongs together stands together.
    nodes: nodes.sort((a, b) => (a.home ?? "").localeCompare(b.home ?? "")),
    ...pairUp(drawn, (end) => end.key, () => true),
  };
}

/**
 * The workloads and external tools and who talks to whom; actors, jobs, events and databases join when their layer is
 * on, on the whole graph also those nothing is connected to. With a workload open: its services, and around them only
 * what they talk to. With an element open: its neighbours.
 */
export function buildMap(graph: Graph, edges: Edge[], links: Link[], layers: ReadonlySet<Layer>, open?: Scope, loose: LooseEnds = NOTHING_LOOSE): GraphMap {
  if (open?.kind === "element") return buildElementMap(graph, links, open, loose);
  const mainOf = nodeLookup(graph, open?.inside);
  const connected = new Set(edges.flatMap((edge) => [mainOf(edge.from), mainOf(edge.to)]));
  const satellites = new Map<string, End>();
  const nodeOf = (end: End): string | undefined => {
    const main = mainOf(end);
    if (main !== undefined) return main;
    const layer = LAYER_OF[end.type];
    if (!layer || !layers.has(layer)) return undefined;
    satellites.set(end.key, end);
    return end.key;
  };
  const own = open ? linksOf(graph, links, open) : links;
  const { pairs, inner } = pairUp(layers.has("events") ? splitEvents(own) : own, nodeOf, (id) => !satellites.has(id));

  // On the whole graph nothing is missing: what stands alone is what somebody forgot.
  if (!open) for (const end of Object.values(graph.outside).flat()) if (end.type !== "externalTool" && !isBuiltIn(end)) nodeOf(end);

  const alone = (id: string) => edges.length > 0 && !connected.has(id);
  const services = (open?.services ?? []).map((service): MapNode => ({ id: service.id, kind: "service", name: service.name, ...countElements([service]), alone: alone(service.id) }));
  const workloads = graph.workloads.map((workload): MapNode => ({
    id: workload.id,
    kind: "workload",
    name: workload.name,
    services: workload.services.map((service) => service.name),
    ...countElements(workload.services),
    alone: alone(workload.id),
  }));
  const tools = graph.tools.map((tool): MapNode => ({
    id: tool.id,
    kind: "tool",
    name: tool.name,
    operations: tool.services.flatMap((service) => service.elements).filter((end) => end.ref.type === "externalTool" && end.ref.endpointKey).length,
    alone: alone(tool.id),
  }));
  const drawn = new Set(pairs.flatMap((pair) => [pair.a, pair.b]));
  const around = [...workloads, ...tools].filter((node) => !open || drawn.has(node.id));
  const outside = [...satellites.values()].map((end): MapNode => ({ id: end.key, kind: "satellite", end, loose: loose.get(end.key) }));
  return { nodes: [...services, ...around, ...outside], pairs, inner };
}
