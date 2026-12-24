import type { Edge, End, Graph, Link } from "./model";
import { nodeLookup } from "./model";

export type Layer = "outside" | "databases";

export type MapNode =
  | { id: string; kind: "workload"; name: string; services: string[]; endpoints: number; functions: number; alone: boolean }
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
  /** Both ends are workloads or tools: only these lines carry a label and open. */
  main: boolean;
  eventsOnly: boolean;
  counts: { http: number; rpc: number; tool: number; event: number };
};

const LAYER_OF: Partial<Record<End["type"], Layer>> = { actor: "outside", cronJob: "outside", database: "databases" };

/** Events are counted once each, however many send or receive them. */
export function countLinks(links: Link[]): MapPair["counts"] {
  return {
    http: links.filter((link) => link.kind === "http").length,
    rpc: links.filter((link) => link.kind === "rpc").length,
    tool: links.filter((link) => link.kind === "tool").length,
    event: new Set(links.flatMap((link) => (link.via ? [link.via.key] : []))).size,
  };
}

/** The workloads and external tools and who talks to whom; actors, jobs and databases join when their layer is on. */
export function buildMap(graph: Graph, edges: Edge[], links: Link[], layers: ReadonlySet<Layer>): { nodes: MapNode[]; pairs: MapPair[] } {
  const mainOf = nodeLookup(graph);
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
  const isMain = new Set([...graph.workloads, ...graph.tools].map((node) => node.id));
  for (const link of links) {
    const a = nodeOf(link.from);
    const b = nodeOf(link.to);
    if (a === undefined || b === undefined || a === b) continue;
    const turned = pairs.get(`${b}~${a}`);
    const pair = turned ?? pairs.get(`${a}~${b}`) ?? { id: `${a}~${b}`, a, b, forward: false, back: false, links: [], main: isMain.has(a) && isMain.has(b), eventsOnly: false, counts: { http: 0, rpc: 0, tool: 0, event: 0 } };
    if (turned) pair.back = true;
    else pair.forward = true;
    pair.links.push(link);
    pairs.set(pair.id, pair);
  }
  for (const pair of pairs.values()) {
    pair.eventsOnly = pair.links.every((link) => link.kind === "event");
    pair.counts = countLinks(pair.links);
  }

  const nodes: MapNode[] = graph.workloads.map((workload) => {
    const elements = workload.services.flatMap((service) => service.elements);
    const endpoints = elements.filter((end) => end.type === "endpoint").length;
    return {
      id: workload.id,
      kind: "workload",
      name: workload.name,
      services: workload.services.map((service) => service.name),
      endpoints,
      functions: elements.length - endpoints,
      alone: edges.length > 0 && !connected.has(workload.id),
    };
  });
  const tools = graph.tools.map((tool): MapNode => ({
    id: tool.id,
    kind: "tool",
    name: tool.name,
    operations: tool.services.flatMap((service) => service.elements).filter((end) => end.ref.type === "externalTool" && end.ref.endpointKey).length,
    alone: edges.length > 0 && !connected.has(tool.id),
  }));
  return { nodes: [...nodes, ...tools, ...[...satellites.values()].map((end): MapNode => ({ id: end.key, kind: "satellite", end }))], pairs: [...pairs.values()] };
}
