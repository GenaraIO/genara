import { linksOf, nodeLookup, type Edge, type End, type Graph, type Link, type Scope, type ServiceNode } from "./model";

export type Layer = "outside" | "databases";

export type MapNode =
  | { id: string; kind: "workload"; name: string; services: string[]; endpoints: number; functions: number; alone: boolean }
  | { id: string; kind: "service"; name: string; endpoints: number; functions: number; alone: boolean }
  | { id: string; kind: "tool"; name: string; operations: number; alone: boolean }
  | { id: string; kind: "satellite"; end: End };

/** One line between two nodes, whatever talks over it; `forward` is a to b, `back` is b to a. */
export type MapPair = {
  id: string;
  a: string;
  b: string;
  forward: boolean;
  back: boolean;
  links: Link[];
  /** No end is an actor, job or database: only these lines carry a label and open. */
  main: boolean;
  eventsOnly: boolean;
  counts: { http: number; rpc: number; tool: number; local: number; event: number };
};

const LAYER_OF: Partial<Record<End["type"], Layer>> = { actor: "outside", cronJob: "outside", database: "databases" };

/** Events are counted once each, however many send or receive them. */
export function countLinks(links: Link[]): MapPair["counts"] {
  return {
    http: links.filter((link) => link.kind === "http").length,
    rpc: links.filter((link) => link.kind === "rpc").length,
    tool: links.filter((link) => link.kind === "tool").length,
    local: links.filter((link) => link.kind === "local").length,
    event: new Set(links.flatMap((link) => (link.via ? [link.via.key] : []))).size,
  };
}

const countElements = (services: ServiceNode[]) => {
  const elements = services.flatMap((service) => service.elements);
  const endpoints = elements.filter((end) => end.type === "endpoint").length;
  return { endpoints, functions: elements.length - endpoints };
};

/**
 * The workloads and external tools and who talks to whom; actors, jobs and databases join when their layer is on.
 * With a workload open: its services, and around them only what they talk to.
 */
export function buildMap(graph: Graph, edges: Edge[], links: Link[], layers: ReadonlySet<Layer>, open?: Scope): { nodes: MapNode[]; pairs: MapPair[] } {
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

  const pairs = new Map<string, MapPair>();
  for (const link of open ? linksOf(graph, links, open) : links) {
    const a = nodeOf(link.from);
    const b = nodeOf(link.to);
    if (a === undefined || b === undefined || a === b) continue;
    const turned = pairs.get(`${b}~${a}`);
    const pair = turned ?? pairs.get(`${a}~${b}`) ?? { id: `${a}~${b}`, a, b, forward: false, back: false, links: [], main: !satellites.has(a) && !satellites.has(b), eventsOnly: false, counts: countLinks([]) };
    if (turned) pair.back = true;
    else pair.forward = true;
    pair.links.push(link);
    pairs.set(pair.id, pair);
  }
  for (const pair of pairs.values()) {
    pair.eventsOnly = pair.links.every((link) => link.kind === "event");
    pair.counts = countLinks(pair.links);
  }

  const alone = (id: string) => edges.length > 0 && !connected.has(id);
  const own = (open?.services ?? []).map((service): MapNode => ({ id: service.id, kind: "service", name: service.name, ...countElements([service]), alone: alone(service.id) }));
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
  const drawn = new Set([...pairs.values()].flatMap((pair) => [pair.a, pair.b]));
  const around = [...workloads, ...tools].filter((node) => !open || drawn.has(node.id));
  return { nodes: [...own, ...around, ...[...satellites.values()].map((end): MapNode => ({ id: end.key, kind: "satellite", end }))], pairs: [...pairs.values()] };
}
