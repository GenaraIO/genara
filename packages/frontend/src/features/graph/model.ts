import { refKey, type ElementRef } from "@genara-io/model";
import type { ConnectionResponse, WorkloadResponse } from "@core/schemas/connection";
import type { ElementTypeName, FlowPalette, PaletteEntry } from "@core/schemas/flow";

/** An element that can stand at the end of a connection. */
export type End = { key: string; ref: ElementRef; type: ElementTypeName; label: string; detail?: string; serviceId?: string };

export type ServiceNode = { id: string; name: string; workloadId: string; elements: End[] };

/** Services that run as one process. A service in no workload is one of its own, under the id of the service. */
export type WorkloadNode = { id: string; name: string; services: ServiceNode[] };

export type Graph = {
  ends: ReadonlyMap<string, End>;
  services: ServiceNode[];
  workloads: WorkloadNode[];
  /** Each external tool as a node like a workload, under the id of the tool: its elements are its operations. */
  tools: WorkloadNode[];
  /** The kinds outside a service, by name. */
  outside: Record<"actor" | "cronJob" | "externalTool" | "event" | "database", End[]>;
  /** One end per tool operation some connection names, beside the tool as a whole. */
  toolOperations: End[];
};

/** A connection with its two ends resolved. */
export type Edge = { key: string; id: string; from: End; to: End; access?: "read" | "readwrite"; flows: { id: string; name: string }[] };

/** How a call travels: derived from the two ends and their workloads, never stored. */
export const LINK_KINDS = ["http", "rpc", "event", "local", "database", "tool", "schedule"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** What talks to what. An event joins its senders and its receivers; `edges` are the connections behind the link. */
export type Link = { from: End; to: End; via?: End; kind: LinkKind; edges: Edge[] };

/** A service where elements are named by their key. */
export const serviceKey = (id: string): string => `service:${id}`;

const byLabel = (a: End, b: End) => a.label.localeCompare(b.label);

/** `GET /orders/:id` in its two parts. */
export const splitEndpoint = (label: string): { method: string; path: string } => {
  const at = label.indexOf(" ");
  return at < 0 ? { method: "", path: label } : { method: label.slice(0, at), path: label.slice(at + 1) };
};

// Endpoints by path, then functions by name.
const byElement = (a: End, b: End) =>
  a.type !== b.type
    ? a.type === "endpoint"
      ? -1
      : 1
    : a.type === "endpoint"
      ? splitEndpoint(a.label).path.localeCompare(splitEndpoint(b.label).path) || byLabel(a, b)
      : byLabel(a, b);

const toEnd = (type: ElementTypeName, entry: PaletteEntry): End => {
  const ref: ElementRef = { type, id: entry.id };
  return { key: refKey(ref), ref, type, label: entry.label, ...(entry.detail ? { detail: entry.detail } : {}), ...(entry.serviceId ? { serviceId: entry.serviceId } : {}) };
};

/** The element a reference means. A tool operation no connection names yet is known by its tool; what is gone gives nothing. */
export function endOf(graph: Graph, ref: ElementRef): End | undefined {
  const end = graph.ends.get(refKey(ref));
  if (end || ref.type !== "externalTool" || !ref.endpointKey) return end;
  const tool = graph.ends.get(refKey({ type: ref.type, id: ref.id }));
  return tool && operationOf(tool, ref.id, ref.endpointKey);
}

const operationOf = (tool: End, id: string, endpointKey: string): End => {
  const ref: ElementRef = { type: "externalTool", id, endpointKey };
  return { key: refKey(ref), ref, type: "externalTool", label: `${tool.label} · ${endpointKey}` };
};

/** What an element belongs to: its service, or the tool of an operation. */
export function homeLookup(graph: Graph): (end: End) => string | undefined {
  const homes = new Map([...graph.services, ...graph.tools].map((entry) => [entry.id, entry.name]));
  return (end) => homes.get(end.serviceId ?? (end.ref.type === "externalTool" && end.ref.endpointKey ? end.ref.id : ""));
}

export function buildGraph(palette: FlowPalette, workloads: Pick<WorkloadResponse, "id" | "name" | "serviceIds">[], connections: ConnectionResponse[]): Graph {
  const elements = [...palette.endpoints.map((entry) => toEnd("endpoint", entry)), ...palette.functions.map((entry) => toEnd("function", entry))].sort(byElement);
  const elementsOf = new Map<string, End[]>();
  for (const end of elements) if (end.serviceId) elementsOf.set(end.serviceId, [...(elementsOf.get(end.serviceId) ?? []), end]);

  const names = new Map(palette.services.map((service) => [service.id, service.name]));
  const node = (id: string, workloadId: string): ServiceNode => ({ id, name: names.get(id) ?? id, workloadId, elements: elementsOf.get(id) ?? [] });
  const grouped = new Set(workloads.flatMap((workload) => workload.serviceIds));
  const nodes: WorkloadNode[] = [
    ...workloads.map((workload) => ({ id: workload.id, name: workload.name, services: workload.serviceIds.filter((id) => names.has(id)).map((id) => node(id, workload.id)) })),
    ...palette.services.filter((service) => !grouped.has(service.id)).map((service) => ({ id: service.id, name: service.name, services: [node(service.id, service.id)] })),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const outside = {
    actor: palette.actors.map((entry) => toEnd("actor", entry)),
    cronJob: palette.cronJobs.map((entry) => toEnd("cronJob", entry)).sort(byLabel),
    externalTool: palette.tools.map((entry) => toEnd("externalTool", entry)).sort(byLabel),
    event: palette.events.map((entry) => toEnd("event", entry)).sort(byLabel),
    database: palette.databases.map((entry) => toEnd("database", entry)).sort(byLabel),
  };
  const ends = new Map([...elements, ...Object.values(outside).flat()].map((end) => [end.key, end]));
  // The palette lists tools as a whole; an operation is known from the connections that name it.
  const toolOperations: End[] = [];
  for (const { from, to } of connections) {
    for (const { type, id, endpointKey } of [from, to]) {
      if (!endpointKey) continue;
      const tool = ends.get(refKey({ type, id }));
      if (!tool) continue;
      const end = operationOf(tool, id, endpointKey);
      if (ends.has(end.key)) continue;
      ends.set(end.key, end);
      toolOperations.push(end);
    }
  }
  toolOperations.sort(byLabel);
  const wholeUsed = new Set(connections.flatMap(({ from, to }) => [from, to]).flatMap((end) => (end.type === "externalTool" && !end.endpointKey ? [end.id] : [])));
  const tools = outside.externalTool.map((tool): WorkloadNode => {
    const id = tool.ref.id;
    const operations = toolOperations.filter((end) => end.ref.id === id);
    // The tool as a whole is an element of its own when a connection means it, or when no operation is known.
    return { id, name: tool.label, services: [{ id, name: tool.label, workloadId: id, elements: [...(wholeUsed.has(id) || operations.length === 0 ? [tool] : []), ...operations] }] };
  });
  return { ends, services: nodes.flatMap((workload) => workload.services), workloads: nodes, tools, outside, toolOperations };
}

export const pairKey = (from: Pick<End, "key">, to: Pick<End, "key">): string => `${from.key}>${to.key}`;

const keyOf = ({ type, id, endpointKey }: ConnectionResponse["from"]) => refKey({ type, id, ...(endpointKey ? { endpointKey } : {}) } as ElementRef);

/** The connections whose two ends the project has. */
export function buildEdges(graph: Graph, connections: ConnectionResponse[]): Edge[] {
  return connections.flatMap((connection) => {
    const from = graph.ends.get(keyOf(connection.from));
    const to = graph.ends.get(keyOf(connection.to));
    if (!from || !to) return [];
    return [{ key: pairKey(from, to), id: connection.id, from, to, ...(to.type === "database" ? { access: connection.access ?? ("readwrite" as const) } : {}), flows: connection.flows }];
  });
}

export function workloadLookup(graph: Graph): (end: End) => string | undefined {
  const of = new Map(graph.services.map((service) => [service.id, service.workloadId]));
  return (end) => (end.serviceId ? of.get(end.serviceId) : undefined);
}

/** The node an end belongs to in the pictures: its workload or the external tool itself; in the workload `inside`, its service. */
export function nodeLookup(graph: Graph, inside?: string): (end: End) => string | undefined {
  const workloadOf = workloadLookup(graph);
  return (end) => {
    if (end.type === "externalTool") return end.ref.id;
    const workload = workloadOf(end);
    return workload !== undefined && workload === inside ? end.serviceId : workload;
  };
}

/** The name of an element where its tool stands beside it: the operation alone. */
export const ownName = (end: End): string => (end.ref.type === "externalTool" && end.ref.endpointKey) || end.label;

/** What one page of the graph has open. A workload of one service opens as that service; the id of an element is its key. */
export type Scope = {
  id: string;
  name: string;
  services: ServiceNode[];
  /** The workload whose services stand as nodes of their own. */
  inside?: string;
  /** The steps between the whole graph and here. */
  above: { id: string; name: string }[];
} & ({ kind: "workload" | "service" | "tool" } | { kind: "element"; element: End });

export function findScope(graph: Graph, id: string): Scope | undefined {
  const tool = graph.tools.find((entry) => entry.id === id);
  if (tool) return { id, name: tool.name, kind: "tool", services: tool.services, above: [] };
  const workload = graph.workloads.find((entry) => entry.id === id);
  if (workload && workload.services.length !== 1) return { id, name: workload.name, kind: "workload", services: workload.services, inside: id, above: [] };
  const service = workload?.services[0] ?? graph.services.find((entry) => entry.id === id);
  const home = graph.workloads.find((entry) => entry.id === service?.workloadId);
  if (service && home) {
    const shared = home.services.length > 1;
    return { id: service.id, name: shared ? service.name : home.name, kind: "service", services: [service], inside: home.id, above: shared ? [{ id: home.id, name: home.name }] : [] };
  }
  const element = graph.ends.get(id);
  if (!element) return undefined;
  const homeId = element.type === "externalTool" ? element.ref.id : element.serviceId;
  const parent = homeId === undefined ? undefined : findScope(graph, homeId);
  return { id, name: ownName(element), kind: "element", element, services: [], above: parent ? [...parent.above, { id: parent.id, name: parent.name }] : [] };
}

/** The links with an end in what is open; those of an event are the ones that travel as it. */
export function linksOf(graph: Graph, links: Link[], scope: Scope): Link[] {
  if (scope.kind === "element") return links.filter((link) => [link.from, link.to, link.via].some((end) => end?.key === scope.id));
  const nodeOf = nodeLookup(graph, scope.kind === "workload" ? undefined : scope.inside);
  return links.filter((link) => nodeOf(link.from) === scope.id || nodeOf(link.to) === scope.id);
}

export function kindOf(from: End, to: End, workloadOf: (end: End) => string | undefined): LinkKind {
  if (from.type === "event" || to.type === "event") return "event";
  if (to.type === "database") return "database";
  if (from.type === "externalTool" || to.type === "externalTool") return "tool";
  if (from.type === "cronJob") return "schedule";
  if (workloadOf(from) !== undefined && workloadOf(from) === workloadOf(to)) return "local";
  return to.type === "function" ? "rpc" : "http";
}

/** An event nobody receives, or nobody sends, stays an end of its own link: its connection would be lost otherwise. */
export function buildLinks(graph: Graph, edges: Edge[]): Link[] {
  const workloadOf = workloadLookup(graph);
  const receivers = new Map<string, Edge[]>();
  for (const edge of edges) if (edge.from.type === "event") receivers.set(edge.from.key, [...(receivers.get(edge.from.key) ?? []), edge]);
  const sent = new Set<string>();
  const links: Link[] = [];
  for (const edge of edges) {
    if (edge.from.type === "event") continue;
    const heard = edge.to.type === "event" ? receivers.get(edge.to.key) : undefined;
    if (edge.to.type === "event") sent.add(edge.to.key);
    if (heard) for (const next of heard) links.push({ from: edge.from, to: next.to, via: edge.to, kind: "event", edges: [edge, next] });
    else links.push({ from: edge.from, to: edge.to, kind: kindOf(edge.from, edge.to, workloadOf), edges: [edge] });
  }
  for (const [event, heard] of receivers) if (!sent.has(event)) for (const edge of heard) links.push({ from: edge.from, to: edge.to, kind: "event", edges: [edge] });
  return links;
}

/** The links with every event as a stop of its own: from who sends it to the event, and on to who receives it. */
export function splitEvents(links: Link[]): Link[] {
  const halves = new Set<string>();
  return links.flatMap((link) => {
    const [sent, received] = link.edges;
    if (!link.via || !sent || !received) return [link];
    return [sent, received].flatMap((edge) => {
      if (halves.has(edge.id)) return [];
      halves.add(edge.id);
      return [{ from: edge.from, to: edge.to, kind: "event" as const, edges: [edge] }];
    });
  });
}

export const isUnflowed = (edges: Pick<Edge, "flows">[]): boolean => edges.some((edge) => edge.flows.length === 0);

type FlowRef = Edge["flows"][number];

const uniqueFlows = (flows: FlowRef[]): FlowRef[] => [...new Map(flows.map((flow) => [flow.id, flow])).values()];

/** The names of the flows that draw the connections, each once. */
export const flowNames = (edges: Pick<Edge, "flows">[]): string[] => uniqueFlows(edges.flatMap((edge) => edge.flows)).map((flow) => flow.name);

/** The flows that draw the link. One over an event is drawn by those that have both halves, else by those that have one. */
export function flowsOf(link: Link): FlowRef[] {
  const [first, ...others] = link.edges.map((edge) => edge.flows);
  const whole = first!.filter((flow) => others.every((flows) => flows.some((entry) => entry.id === flow.id)));
  return whole.length > 0 ? whole : uniqueFlows(link.edges.flatMap((edge) => edge.flows));
}

export const isInFlow = (link: Link, flowId: string): boolean => flowsOf(link).some((flow) => flow.id === flowId);

export type FlowSummary = FlowRef & { connections: number };

/** Every flow that draws one of the links, by name, with how many of their connections it draws. */
export function collectFlows(links: Link[]): FlowSummary[] {
  const found = new Map<string, { flow: FlowRef; ids: Set<string> }>();
  for (const link of links) {
    for (const flow of flowsOf(link)) {
      const entry = found.get(flow.id) ?? { flow, ids: new Set<string>() };
      for (const edge of link.edges) if (edge.flows.some((own) => own.id === flow.id)) entry.ids.add(edge.id);
      found.set(flow.id, entry);
    }
  }
  return [...found.values()].map(({ flow, ids }) => ({ ...flow, connections: ids.size })).sort((a, b) => a.name.localeCompare(b.name));
}
