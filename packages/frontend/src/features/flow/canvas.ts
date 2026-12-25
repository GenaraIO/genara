import type { Edge, Node } from "@xyflow/react";
import type { ElementTypeName, FlowPalette, PaletteEntry } from "@core/schemas/flow";
import { connectionIdOf, refKey, type ElementRef as ModelRef } from "@genara-io/model";
import { ELEMENT_SIZE } from "@/features/connection/graph/layout";
import { findLoose, type Loose } from "@/features/connection/graph/loose";
import { endOf, homeLookup, kindOf, workloadLookup, type End, type Edge as ConnectionEdge, type LinkKind } from "@/features/connection/graph/model";
import type { Route } from "@/features/connection/graph/route";
import { orientPair } from "@/features/connection/pairs";
import type { ConnectionGraph } from "@/features/connection/useConnectionGraph";
import type { ElementRef, FlowGraph } from "./doc";

/** `home`: the service or tool the element belongs to. An element that is gone keeps its box, without a name. */
export type FlowNodeData = { end: End; home?: string; missing: boolean; /** Why it looks unfinished, with the arrows of this flow counted. */ loose?: Loose };

export type FlowNode = Node<FlowNodeData, "card">;

export type AccessLevel = "read" | "readwrite";

/** How a line looks right now: beside what is lit, or lit itself. */
export type LineLook = "lit" | "dimmed";

export type FlowEdgeData = {
  kind: LinkKind;
  connectionId: string;
  /** The connection it draws; without one, saving creates it. */
  connection?: ConnectionEdge;
  /** On a line into a database: what it may do there. */
  access?: AccessLevel;
  route?: Route;
  /** The way is drawn from the target to the source. */
  flipped?: boolean;
  look?: LineLook;
};

export type FlowEdge = Edge<FlowEdgeData, "line">;

/** Where the palette lists each kind. */
export const PALETTE_KEY = {
  endpoint: "endpoints",
  function: "functions",
  event: "events",
  cronJob: "cronJobs",
  database: "databases",
  externalTool: "tools",
  actor: "actors",
} as const satisfies Record<ElementTypeName, keyof Omit<FlowPalette, "services">>;

export function paletteLookup(palette: FlowPalette): (ref: Pick<ElementRef, "type" | "id">) => PaletteEntry | undefined {
  const maps = Object.fromEntries(
    Object.entries(PALETTE_KEY).map(([type, key]) => [type, new Map(palette[key].map((entry) => [entry.id, entry]))]),
  ) as Record<ElementTypeName, Map<string, PaletteEntry>>;
  return (ref) => maps[ref.type].get(ref.id);
}

/** The document as a canvas: every box as the card of its element, every arrow in the way its connection travels. */
export function toFlow(flow: FlowGraph, { graph, edges: connections }: Pick<ConnectionGraph, "graph" | "edges">): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const homeOf = homeLookup(graph);
  const workloadOf = workloadLookup(graph);
  const known = new Map(connections.map((connection) => [connection.id, connection]));
  const nodes = flow.nodes.map(({ key, ref, position }): FlowNode => {
    const found = endOf(graph, ref as ModelRef);
    const end = found ?? { key: refKey(ref), ref: ref as ModelRef, type: ref.type, label: "" };
    return { id: key, type: "card", position, width: ELEMENT_SIZE.w, height: ELEMENT_SIZE.h, data: { end, home: homeOf(end), missing: !found } };
  });

  const ends = new Map(nodes.map((node) => [node.id, node.data.end]));
  const edges = flow.edges.flatMap((edge): FlowEdge[] => {
    const from = ends.get(edge.fromNode);
    const to = ends.get(edge.toNode);
    if (!from || !to || edge.fromNode === edge.toNode) return [];
    const connectionId = connectionIdOf(from.ref, to.ref);
    const connection = known.get(connectionId);
    // A new arrow into a database is created read and write, as the server does.
    const access = to.type === "database" ? (connection?.access ?? "readwrite") : undefined;
    return [
      {
        id: edge.key,
        type: "line",
        source: edge.fromNode,
        target: edge.toNode,
        data: { kind: kindOf(from, to, workloadOf), connectionId, ...(connection ? { connection } : {}), ...(access ? { access } : {}) },
      },
    ];
  });
  const drawn = edges.map((edge) => ({ from: ends.get(edge.source)!, to: ends.get(edge.target)! }));
  const loose = findLoose(graph, [...connections, ...drawn]);
  return { nodes: nodes.map((node) => ({ ...node, data: { ...node.data, loose: loose.get(node.data.end.key) } })), edges };
}

/** The two nodes in the direction the pair is connected in, or undefined when they cannot be connected. */
export function orientNodes(
  graph: FlowGraph,
  source: string,
  target: string,
): { fromNode: string; toNode: string } | undefined {
  const refs = new Map(graph.nodes.map((node) => [node.key, node.ref]));
  const from = refs.get(source);
  const to = refs.get(target);
  if (!from || !to || source === target) return undefined;
  const pair = orientPair({ type: from.type, node: source }, { type: to.type, node: target });
  return pair ? { fromNode: pair.from.node, toNode: pair.to.node } : undefined;
}

const sameData = (a: FlowNodeData, b: FlowNodeData) => a.end.key === b.end.key && a.end.label === b.end.label && a.home === b.home && a.missing === b.missing && a.loose === b.loose;

/** Takes the document's nodes but keeps what React Flow owns: measured size, selection, a drag in progress. */
export function mergeNodes(current: FlowNode[], next: FlowNode[], dragging: ReadonlySet<string>): FlowNode[] {
  const byId = new Map(current.map((node) => [node.id, node]));
  return next.map((node) => {
    const previous = byId.get(node.id);
    if (!previous) return node;
    const position = dragging.has(node.id) ? previous.position : node.position;
    const data = sameData(previous.data, node.data) ? previous.data : node.data;
    const moved = position.x !== previous.position.x || position.y !== previous.position.y;
    return moved || data !== previous.data ? { ...previous, position, data } : previous;
  });
}

/** The document's edges with the selection React Flow owns. */
export function mergeEdges(current: FlowEdge[], next: FlowEdge[]): FlowEdge[] {
  const selected = new Set(current.filter((edge) => edge.selected).map((edge) => edge.id));
  return next.map((edge) => (selected.has(edge.id) ? { ...edge, selected: true } : edge));
}

export function nextPosition(graph: FlowGraph): { x: number; y: number } {
  if (graph.nodes.length === 0) return { x: 80, y: 120 };
  const rightmost = graph.nodes.reduce((max, node) => (node.position.x > max.position.x ? node : max));
  return { x: rightmost.position.x + ELEMENT_SIZE.w + 74, y: rightmost.position.y };
}
