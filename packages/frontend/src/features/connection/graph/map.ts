import type { Edge, End, Graph, Link } from "./model";
import { workloadLookup } from "./model";

export type Layer = "outside" | "databases" | "tools";

export type MapNode =
  | { id: string; kind: "workload"; name: string; services: string[]; endpoints: number; functions: number; alone: boolean }
  | { id: string; kind: "satellite"; end: End };

/** One line between two nodes, whatever talks over it; `forward` is a to b, `back` is b to a. */
export type MapPair = {
  id: string;
  a: string;
  b: string;
  forward: boolean;
  back: boolean;
  links: Link[];
  /** Both ends are workloads: only these lines carry a label and open. */
  main: boolean;
  eventsOnly: boolean;
  counts: { http: number; rpc: number; event: number };
};

const LAYER_OF: Partial<Record<End["type"], Layer>> = { actor: "outside", cronJob: "outside", database: "databases", externalTool: "tools" };

/** Events are counted once each, however many send or receive them. */
export function countLinks(links: Link[]): MapPair["counts"] {
  return {
    http: links.filter((link) => link.kind === "http").length,
    rpc: links.filter((link) => link.kind === "rpc").length,
    event: new Set(links.flatMap((link) => (link.via ? [link.via.key] : []))).size,
  };
}

/** The workloads and who talks to whom; actors, databases and tools join when their layer is on. */
export function buildMap(graph: Graph, edges: Edge[], links: Link[], layers: ReadonlySet<Layer>): { nodes: MapNode[]; pairs: MapPair[] } {
  const workloadOf = workloadLookup(graph);
  const connected = new Set(edges.flatMap((edge) => [workloadOf(edge.from), workloadOf(edge.to)]));
  const satellites = new Map<string, End>();
  const nodeOf = (end: End): string | undefined => {
    const workload = workloadOf(end);
    if (workload !== undefined) return workload;
    const layer = LAYER_OF[end.type];
    if (!layer || !layers.has(layer)) return undefined;
    // Every operation of a tool stands for the tool.
    const whole = graph.ends.get(`${end.type}:${end.ref.id}`) ?? end;
    satellites.set(whole.key, whole);
    return whole.key;
  };

  const pairs = new Map<string, MapPair>();
  const isWorkload = new Set(graph.workloads.map((workload) => workload.id));
  for (const link of links) {
    const a = nodeOf(link.from);
    const b = nodeOf(link.to);
    if (a === undefined || b === undefined || a === b) continue;
    const turned = pairs.get(`${b}~${a}`);
    const pair = turned ?? pairs.get(`${a}~${b}`) ?? { id: `${a}~${b}`, a, b, forward: false, back: false, links: [], main: isWorkload.has(a) && isWorkload.has(b), eventsOnly: false, counts: { http: 0, rpc: 0, event: 0 } };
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
  return { nodes: [...nodes, ...[...satellites.values()].map((end): MapNode => ({ id: end.key, kind: "satellite", end }))], pairs: [...pairs.values()] };
}
