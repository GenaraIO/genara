import * as Y from 'yjs';
import { ELEMENT_TYPES, connectionIdOf, refKey, type AccessLevel, type ElementRef, type ElementType } from '@genara-io/model';

export type FlowNodeFields = { ref: ElementRef; position?: { x: number; y: number } };
export type FlowEdgeFields = { connectionId: string; fromNode: string; toNode: string };
// A flow as it is stored and saved: nodes and edges by key.
export type FlowGraph = { nodes: Record<string, FlowNodeFields>; edges: Record<string, FlowEdgeFields> };

/** A connection row as the graph reads it. */
export type ConnectionRow = {
  id: string;
  from_type: string;
  from_id: string;
  from_endpoint_key: string | null;
  to_type: string;
  to_id: string;
  to_endpoint_key: string | null;
  access: string | null;
  created_at: Date;
  updated_at: Date;
};

export type Labelled = { label: string; detail?: string; serviceId?: string };
/** What a ref shows, by `<type>:<id>`; services by id apart, since a service is no end. */
export type RefLabels = { refs: Map<string, Labelled>; services: Map<string, string> };

export type RefView = ElementRef & Labelled & { missing?: true };
export type NodeView = { key: string; ref: RefView; position: { x: number; y: number } };
export type EdgeView = { key: string; connectionId: string; fromNode: string; toNode: string; access?: AccessLevel };
export type ConnectionView = { id: string; from: RefView; to: RefView; access?: AccessLevel; flows: { id: string; name: string }[]; createdAt: string; updatedAt: string };
export type ServiceDependency = { fromServiceId: string; toServiceId: string; connections: number; flows: { id: string; name: string }[] };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export const isElementType = (type: unknown): type is ElementType => typeof type === 'string' && (ELEMENT_TYPES as readonly string[]).includes(type);

/** A ref read from stored JSON, or undefined when it is none this version knows. */
export function readRef(value: unknown): ElementRef | undefined {
  if (!isRecord(value) || !isElementType(value.type) || typeof value.id !== 'string' || value.id.length === 0) return undefined;
  return { type: value.type, id: value.id, ...(value.type === 'externalTool' && typeof value.endpointKey === 'string' && value.endpointKey ? { endpointKey: value.endpointKey } : {}) };
}

const readPosition = (value: unknown): { x: number; y: number } | undefined => {
  const { x, y } = (isRecord(value) ? value : {}) as { x?: unknown; y?: unknown };
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y) ? { x, y } : undefined;
};

/** The flow as plain JSON; a node without a known ref and an edge between missing nodes are left out. */
export function readFlowGraph(row: { nodes: unknown; edges: unknown }): FlowGraph {
  const nodes: FlowGraph['nodes'] = {};
  for (const [key, value] of Object.entries(isRecord(row.nodes) ? row.nodes : {})) {
    const ref = isRecord(value) ? readRef(value.ref) : undefined;
    if (!ref) continue;
    const position = readPosition((value as Record<string, unknown>).position);
    nodes[key] = { ref, ...(position ? { position } : {}) };
  }
  const edges: FlowGraph['edges'] = {};
  for (const [key, value] of Object.entries(isRecord(row.edges) ? row.edges : {})) {
    if (!isRecord(value)) continue;
    const { connectionId, fromNode, toNode } = value;
    if (typeof connectionId === 'string' && typeof fromNode === 'string' && typeof toNode === 'string' && fromNode in nodes && toNode in nodes) {
      edges[key] = { connectionId, fromNode, toNode };
    }
  }
  return { nodes, edges };
}

export const fromRef = (row: ConnectionRow): ElementRef => ({ type: row.from_type as ElementType, id: row.from_id, ...(row.from_endpoint_key ? { endpointKey: row.from_endpoint_key } : {}) });
export const toRef = (row: ConnectionRow): ElementRef => ({ type: row.to_type as ElementType, id: row.to_id, ...(row.to_endpoint_key ? { endpointKey: row.to_endpoint_key } : {}) });

const labelKey = (ref: ElementRef): string => `${ref.type}:${ref.id}`;

/** The ref with its label; a deleted target shows as missing. */
export function viewRef(ref: ElementRef, labels: RefLabels): RefView {
  const labelled = labels.refs.get(labelKey(ref));
  const key = ref.endpointKey ? ` ${ref.endpointKey}` : '';
  return labelled ? { ...ref, ...labelled, label: `${labelled.label}${key}` } : { ...ref, label: '', missing: true };
}

/** The flows that draw each connection, by connection id. */
export function flowsByConnection(flows: { id: string; name: string; graph: FlowGraph }[]): Map<string, { id: string; name: string }[]> {
  const drawn = new Map<string, { id: string; name: string }[]>();
  for (const flow of flows) {
    for (const connectionId of new Set(Object.values(flow.graph.edges).map((edge) => edge.connectionId))) {
      drawn.set(connectionId, [...(drawn.get(connectionId) ?? []), { id: flow.id, name: flow.name }]);
    }
  }
  return drawn;
}

export const readAccess = (value: string | null | undefined): AccessLevel | undefined => (value === 'read' || value === 'readwrite' ? value : undefined);

/** The level of a connection into a database, readwrite when none is stored; other connections have none. */
export const accessOf = (row: ConnectionRow): AccessLevel | undefined => (toRef(row).type === 'database' ? (readAccess(row.access) ?? 'readwrite') : undefined);

export function buildConnectionView(row: ConnectionRow, labels: RefLabels, drawn: Map<string, { id: string; name: string }[]>): ConnectionView {
  const access = accessOf(row);
  return {
    id: row.id,
    from: viewRef(fromRef(row), labels),
    to: viewRef(toRef(row), labels),
    ...(access ? { access } : {}),
    flows: drawn.get(row.id) ?? [],
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** The nodes and edges as the canvas reads them, labels resolved; an edge whose connection is gone is dropped. */
export function buildFlowContent(graph: FlowGraph, labels: RefLabels, connections: Map<string, ConnectionRow>): { nodes: NodeView[]; edges: EdgeView[] } {
  const nodes = Object.entries(graph.nodes).map(([key, node]) => ({ key, ref: viewRef(node.ref, labels), position: node.position ?? { x: 0, y: 0 } }));
  const edges = Object.entries(graph.edges).flatMap(([key, edge]) => {
    const connection = connections.get(edge.connectionId);
    if (!connection) return [];
    const access = accessOf(connection);
    return [{ key, ...edge, ...(access ? { access } : {}) }];
  });
  return { nodes, edges };
}

/** A copy without the nodes on one of the ids and the edges on them or on one of the connections; count is what was cut. */
export function cutGraph(graph: FlowGraph, ids: ReadonlySet<string>, connectionIds: ReadonlySet<string> = new Set()): { graph: FlowGraph; count: number } {
  const doomed = new Set(Object.keys(graph.nodes).filter((key) => ids.has(graph.nodes[key]!.ref.id)));
  const edges = Object.fromEntries(
    Object.entries(graph.edges).filter(([, edge]) => !doomed.has(edge.fromNode) && !doomed.has(edge.toNode) && !connectionIds.has(edge.connectionId)),
  );
  const cutEdges = Object.keys(graph.edges).length - Object.keys(edges).length;
  if (doomed.size === 0 && cutEdges === 0) return { graph, count: 0 };
  // A node no edge holds any more goes with its last edge: a flow is a set of connections.
  const held = new Set(Object.values(edges).flatMap((edge) => [edge.fromNode, edge.toNode]));
  const nodes = Object.fromEntries(Object.entries(graph.nodes).filter(([key]) => !doomed.has(key) && (held.has(key) || cutEdges === 0)));
  return { graph: { nodes, edges }, count: doomed.size + cutEdges };
}

const freeKey = (taken: Record<string, unknown>, base: string): string => {
  if (!(base in taken)) return base;
  let attempt = 2;
  while (`${base}-${attempt}` in taken) attempt += 1;
  return `${base}-${attempt}`;
};

/**
 * The flow with the connection drawn: each end merges into the node of its element when the flow has exactly one,
 * otherwise it gets a new node without a position (placed on save). A connection the flow draws already is left alone.
 */
export function addConnectionToGraph(graph: FlowGraph, connection: { id: string; from: ElementRef; to: ElementRef }): { graph: FlowGraph; added: boolean } {
  if (Object.values(graph.edges).some((edge) => edge.connectionId === connection.id)) return { graph, added: false };
  const nodes = { ...graph.nodes };
  const nodeFor = (ref: ElementRef): string => {
    const matching = Object.keys(nodes).filter((key) => refKey(nodes[key]!.ref) === refKey(ref));
    if (matching.length === 1) return matching[0]!;
    const key = freeKey(nodes, ref.id);
    nodes[key] = { ref };
    return key;
  };
  const fromNode = nodeFor(connection.from);
  const toNode = nodeFor(connection.to);
  const edges = { ...graph.edges, [freeKey(graph.edges, connection.id)]: { connectionId: connection.id, fromNode, toNode } };
  return { graph: { nodes, edges }, added: true };
}

/** The connection id each edge stands for, from the refs of its nodes: an edge drawn on the canvas has no other. */
export const edgeConnectionId = (graph: FlowGraph, edge: { fromNode: string; toNode: string }): string | undefined => {
  const from = graph.nodes[edge.fromNode]?.ref;
  const to = graph.nodes[edge.toNode]?.ref;
  return from && to ? connectionIdOf(from, to) : undefined;
};

/** Derived, not stored: a connection between ends of two services means the one calls, sends to or reaches the other. */
export function buildServiceDependencies(connections: ConnectionRow[], labels: RefLabels, drawn: Map<string, { id: string; name: string }[]>): ServiceDependency[] {
  const serviceOf = (ref: ElementRef) => labels.refs.get(labelKey(ref))?.serviceId;
  const byPair = new Map<string, ServiceDependency>();
  for (const row of connections) {
    const from = serviceOf(fromRef(row));
    const to = serviceOf(toRef(row));
    if (!from || !to || from === to) continue;
    const entry = byPair.get(`${from}>${to}`) ?? { fromServiceId: from, toServiceId: to, connections: 0, flows: [] };
    entry.connections += 1;
    for (const flow of drawn.get(row.id) ?? []) if (!entry.flows.some((known) => known.id === flow.id)) entry.flows.push(flow);
    byPair.set(`${from}>${to}`, entry);
  }
  return [...byPair.values()];
}

// A fixed client id, so two encodings of one flow agree.
const STATE_CLIENT_ID = 1;

/** The flow as the editor's shared document, base64: one map per node and edge, field by field. */
export function buildCanvasState(graph: FlowGraph): string {
  const doc = new Y.Doc();
  doc.clientID = STATE_CLIENT_ID;
  for (const [key, entries] of [['nodes', graph.nodes], ['edges', graph.edges]] as const) {
    const target = doc.getMap<Y.Map<unknown>>(key);
    for (const [id, fields] of Object.entries(entries)) {
      const map = new Y.Map<unknown>();
      target.set(id, map);
      for (const [field, value] of Object.entries(fields)) map.set(field, value);
    }
  }
  const state = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
  doc.destroy();
  return state;
}
