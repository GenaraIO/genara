import type { Edge, Node } from "@xyflow/react";
import type { ElementTypeName, FlowPalette, FlowResponse, PaletteEntry } from "@core/schemas/flow";
import { connectionIdOf } from "@genara-io/model";
import { translate } from "@/i18n";
import { orientPair } from "@/features/connection/pairs";
import type { ElementRef, FlowGraph } from "./doc";

export type FlowNodeData = {
  label: string;
  detail?: string;
  kind: ElementTypeName;
  refId: string;
  endpointKey?: string;
  missing: boolean;
};

export type FlowNode = Node<FlowNodeData, "flowElement">;

/** A call is drawn solid; an edge leaving an event or a cron job is a trigger and drawn dashed; access goes into a database. */
export type FlowEdgeKind = "call" | "trigger" | "access";

export type AccessLevel = "read" | "readwrite";

export type FlowEdge = Edge<{ kind: FlowEdgeKind; access?: AccessLevel; connectionId: string; isNew: boolean }>;

export const FLOW_NODE_TYPE = "flowElement";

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

const TRIGGERS = new Set<ElementTypeName>(["event", "cronJob"]);

const accessLabel = (access: AccessLevel): string => translate("flow", `edge.${access}`);

export function paletteLookup(palette: FlowPalette): (ref: Pick<ElementRef, "type" | "id">) => PaletteEntry | undefined {
  const maps = Object.fromEntries(
    Object.entries(PALETTE_KEY).map(([type, key]) => [type, new Map(palette[key].map((entry) => [entry.id, entry]))]),
  ) as Record<ElementTypeName, Map<string, PaletteEntry>>;
  return (ref) => maps[ref.type].get(ref.id);
}

/** The edge kind by its two ends. */
export const edgeKind = (from: ElementTypeName, to: ElementTypeName): FlowEdgeKind =>
  to === "database" ? "access" : TRIGGERS.has(from) ? "trigger" : "call";

/**
 * The document as a canvas. An edge's connection is derived from the refs of its nodes; `known` are the connection ids
 * that exist with their access, so an edge whose connection saving would create shows as new.
 */
export function toFlow(
  graph: FlowGraph,
  palette: FlowPalette,
  known: ReadonlyMap<string, AccessLevel | undefined>,
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const lookup = paletteLookup(palette);
  const nodes: FlowNode[] = graph.nodes.map((node) => {
    const entry = lookup(node.ref);
    return {
      id: node.key,
      type: FLOW_NODE_TYPE,
      position: node.position,
      data: {
        label: entry?.label ?? "",
        detail: node.ref.endpointKey ?? entry?.detail,
        kind: node.ref.type,
        refId: node.ref.id,
        endpointKey: node.ref.endpointKey,
        missing: entry === undefined,
      },
    };
  });

  const refs = new Map(graph.nodes.map((node) => [node.key, node.ref]));
  const edges: FlowEdge[] = graph.edges.flatMap((edge): FlowEdge[] => {
    const from = refs.get(edge.fromNode);
    const to = refs.get(edge.toNode);
    if (!from || !to) return [];
    const connectionId = connectionIdOf(from, to);
    const kind = edgeKind(from.type, to.type);
    const isNew = !known.has(connectionId);
    // A new arrow into a database is created read and write, as the server does.
    const access = kind === "access" ? (known.get(connectionId) ?? "readwrite") : undefined;
    return [
      {
        id: edge.key,
        source: edge.fromNode,
        target: edge.toNode,
        ...(access ? { label: accessLabel(access) } : {}),
        data: { kind, connectionId, isNew, ...(access ? { access } : {}) },
      },
    ];
  });

  return { nodes, edges };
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

const sameData = (a: FlowNodeData, b: FlowNodeData) =>
  a.label === b.label && a.detail === b.detail && a.kind === b.kind && a.refId === b.refId && a.missing === b.missing;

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

export function mergeEdges(current: FlowEdge[], next: FlowEdge[]): FlowEdge[] {
  const byId = new Map(current.map((edge) => [edge.id, edge]));
  return next.map((edge) => {
    const previous = byId.get(edge.id);
    if (!previous) return edge;
    const same =
      previous.source === edge.source &&
      previous.target === edge.target &&
      previous.data?.kind === edge.data?.kind &&
      previous.data?.access === edge.data?.access &&
      previous.data?.isNew === edge.data?.isNew &&
      previous.data?.connectionId === edge.data?.connectionId;
    return same ? previous : { ...edge, selected: previous.selected };
  });
}

export function nextPosition(graph: FlowGraph): { x: number; y: number } {
  if (graph.nodes.length === 0) return { x: 80, y: 120 };
  const rightmost = graph.nodes.reduce((max, node) => (node.position.x > max.position.x ? node : max));
  return { x: rightmost.position.x + 260, y: rightmost.position.y };
}

/** The REST view as a canvas: labels are already resolved, nothing here is editable. */
export function fromView(flow: FlowResponse): { nodes: FlowNode[]; edges: Edge[] } {
  const nodes: FlowNode[] = flow.nodes.map((node) => ({
    id: node.key,
    type: FLOW_NODE_TYPE,
    position: node.position,
    data: {
      label: node.ref.label,
      detail: node.ref.detail,
      kind: node.ref.type,
      refId: node.ref.id,
      endpointKey: node.ref.endpointKey,
      missing: node.ref.missing === true,
    },
  }));
  const edges: Edge[] = flow.edges.map((edge) => ({
    id: edge.key,
    source: edge.fromNode,
    target: edge.toNode,
    ...(edge.access ? { label: accessLabel(edge.access) } : {}),
  }));
  return { nodes, edges };
}
