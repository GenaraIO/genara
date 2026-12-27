import * as Y from "yjs";
import type { ElementRefRequest, FlowPosition } from "@core/schemas/flow";
import { ELEMENT_TYPES, refKey } from "@genara-io/model";

const NODES_KEY = "nodes";
const EDGES_KEY = "edges";

export const nodesMap = (doc: Y.Doc): Y.Map<Y.Map<unknown>> => doc.getMap<Y.Map<unknown>>(NODES_KEY);
export const edgesMap = (doc: Y.Doc): Y.Map<Y.Map<unknown>> => doc.getMap<Y.Map<unknown>>(EDGES_KEY);

export type ElementRef = ElementRefRequest;

/** A box on the canvas: the element it shows. Several boxes may show one element ("apart"), or one box all its ends ("merged"). */
export type FlowDocNode = { key: string; ref: ElementRef; position: FlowPosition };

/** An arrow between two boxes: it stands for the connection between their elements, which saving creates when it is new. */
export type FlowDocEdge = { key: string; fromNode: string; toNode: string; connectionId?: string };

export type FlowGraph = { nodes: FlowDocNode[]; edges: FlowDocEdge[] };

/** The canvas as PUT flows/:id/canvas takes it. */
export type FlowCanvasBody = {
  nodes: Record<string, { ref: ElementRef; position?: FlowPosition }>;
  edges: Record<string, { fromNode: string; toNode: string; connectionId?: string }>;
};

const KNOWN_TYPES = new Set<string>(ELEMENT_TYPES);

const asString = (value: unknown): string | undefined => (typeof value === "string" && value.length > 0 ? value : undefined);

const round = (position: FlowPosition): FlowPosition => ({ x: Math.round(position.x), y: Math.round(position.y) });

function readRef(value: unknown): ElementRef | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { type, id, endpointKey } = value as Record<string, unknown>;
  if (typeof type !== "string" || !KNOWN_TYPES.has(type) || !asString(id)) return undefined;
  const key = type === "externalTool" ? asString(endpointKey) : undefined;
  return { type: type as ElementRef["type"], id: id as string, ...(key ? { endpointKey: key } : {}) };
}

function readPosition(value: unknown): FlowPosition | undefined {
  const { x, y } = (value && typeof value === "object" ? value : {}) as { x?: unknown; y?: unknown };
  return typeof x === "number" && typeof y === "number" ? { x, y } : undefined;
}

/** Undo for this tab's own canvas steps: whatever the provider applies carries its origin and is never tracked. */
export function createOwnUndo(doc: Y.Doc): Y.UndoManager {
  return new Y.UndoManager([nodesMap(doc), edgesMap(doc)]);
}

/** The keys of boxes and arrows stay: saved again, the canvas changes only where somebody changed it. */
export function docFromCanvas(canvas: FlowCanvasBody): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => {
    for (const [key, { ref, position }] of Object.entries(canvas.nodes)) setNode(doc, key, ref, position ?? { x: 0, y: 0 });
    for (const [key, edge] of Object.entries(canvas.edges)) setEdge(doc, key, edge);
  });
  return doc;
}

// Touches only `position`, so each node is its own Y.Map.
export function moveNode(doc: Y.Doc, key: string, position: FlowPosition): boolean {
  const node = nodesMap(doc).get(key);
  if (!node) return false;
  node.set("position", round(position));
  return true;
}

/** Moves many boxes in one step, so one undo takes it back. */
export function placeNodes(doc: Y.Doc, positions: ReadonlyMap<string, FlowPosition>): void {
  doc.transact(() => {
    for (const [key, position] of positions) moveNode(doc, key, position);
  });
}

function setNode(doc: Y.Doc, key: string, ref: ElementRef, position: FlowPosition): void {
  const map = new Y.Map<unknown>();
  nodesMap(doc).set(key, map);
  map.set("ref", { ...ref });
  map.set("position", round(position));
}

function setEdge(doc: Y.Doc, key: string, { fromNode, toNode, connectionId }: FlowCanvasBody["edges"][string]): void {
  const map = new Y.Map<unknown>();
  edgesMap(doc).set(key, map);
  map.set("fromNode", fromNode);
  map.set("toNode", toNode);
  if (connectionId) map.set("connectionId", connectionId);
}

export function addNode(doc: Y.Doc, ref: ElementRef, position: FlowPosition): string {
  const key = crypto.randomUUID();
  doc.transact(() => setNode(doc, key, ref, position));
  return key;
}

/** Boxes and the arrows between them in one step, so one undo takes them back. */
export function insertStep(doc: Y.Doc, { nodes, edges }: { nodes: FlowDocNode[]; edges: { fromNode: string; toNode: string }[] }, origin?: unknown): void {
  doc.transact(() => {
    for (const { key, ref, position } of nodes) setNode(doc, key, ref, position);
    for (const { fromNode, toNode } of edges) addEdge(doc, fromNode, toNode);
  }, origin);
}

/** Also removes every edge touching the nodes; the connections stay. */
export function removeNodes(doc: Y.Doc, keys: string[]): void {
  const gone = new Set(keys);
  doc.transact(() => {
    for (const key of gone) nodesMap(doc).delete(key);
    for (const [key, edge] of edgesMap(doc).entries()) {
      if (gone.has(edge.get("fromNode") as string) || gone.has(edge.get("toNode") as string)) edgesMap(doc).delete(key);
    }
  });
}

/** Returns the new edge's key, or null for a self-loop, a duplicate or an unknown end. */
export function addEdge(doc: Y.Doc, fromNode: string, toNode: string): string | null {
  if (fromNode === toNode) return null;
  const nodes = nodesMap(doc);
  if (!nodes.has(fromNode) || !nodes.has(toNode)) return null;
  for (const edge of edgesMap(doc).values()) {
    if (edge.get("fromNode") === fromNode && edge.get("toNode") === toNode) return null;
  }
  const key = crypto.randomUUID();
  doc.transact(() => setEdge(doc, key, { fromNode, toNode }));
  return key;
}

export function removeEdges(doc: Y.Doc, keys: string[]): void {
  doc.transact(() => {
    for (const key of keys) edgesMap(doc).delete(key);
  });
}

/**
 * Merges boxes of one element into the first: their edges move onto it, an edge that would then repeat or loop goes.
 * False when the boxes show different elements.
 */
export function mergeNodes(doc: Y.Doc, keys: string[]): boolean {
  const nodes = nodesMap(doc);
  const refs = keys.map((key) => readRef(nodes.get(key)?.get("ref")));
  if (keys.length < 2 || refs.some((ref) => !ref) || new Set(refs.map((ref) => refKey(ref!))).size !== 1) return false;
  const [keep, ...rest] = keys as [string, ...string[]];
  const merged = new Set(rest);
  doc.transact(() => {
    const seen = new Set<string>();
    for (const [key, edge] of edgesMap(doc).entries()) {
      let from = edge.get("fromNode") as string;
      let to = edge.get("toNode") as string;
      if (merged.has(from)) from = keep;
      if (merged.has(to)) to = keep;
      const pair = `${from}>${to}`;
      if (from === to || seen.has(pair)) {
        edgesMap(doc).delete(key);
        continue;
      }
      seen.add(pair);
      if (edge.get("fromNode") !== from) edge.set("fromNode", from);
      if (edge.get("toNode") !== to) edge.set("toNode", to);
    }
    for (const key of rest) nodes.delete(key);
  });
  return true;
}

/** Splits a box apart: every edge but the first gets a box of its own for the same element, placed below. */
export function splitNode(doc: Y.Doc, key: string): number {
  const node = nodesMap(doc).get(key);
  const ref = readRef(node?.get("ref"));
  const position = readPosition(node?.get("position")) ?? { x: 0, y: 0 };
  if (!ref) return 0;
  const touching = [...edgesMap(doc).entries()].filter(([, edge]) => edge.get("fromNode") === key || edge.get("toNode") === key);
  let made = 0;
  doc.transact(() => {
    for (const [, edge] of touching.slice(1)) {
      made += 1;
      const copy = addNode(doc, ref, { x: position.x, y: position.y + made * 110 });
      if (edge.get("fromNode") === key) edge.set("fromNode", copy);
      else edge.set("toNode", copy);
    }
  });
  return made;
}

/** The canvas as the server stores it. */
export function readCanvas(doc: Y.Doc): FlowCanvasBody {
  const graph = graphOf(doc);
  return {
    nodes: Object.fromEntries(graph.nodes.map((node) => [node.key, { ref: node.ref, position: node.position }])),
    edges: Object.fromEntries(
      graph.edges.map((edge) => [edge.key, { fromNode: edge.fromNode, toNode: edge.toNode, ...(edge.connectionId ? { connectionId: edge.connectionId } : {}) }]),
    ),
  };
}

export function positionsOf(doc: Y.Doc): Record<string, FlowPosition> {
  const positions: Record<string, FlowPosition> = {};
  for (const [key, node] of nodesMap(doc).entries()) {
    const position = readPosition(node.get("position"));
    if (position) positions[key] = position;
  }
  return positions;
}

// The canvas reads the document, not the REST view: a node just added is only here.
export function graphOf(doc: Y.Doc): FlowGraph {
  const nodes: FlowDocNode[] = [];
  for (const [key, node] of nodesMap(doc).entries()) {
    // A kind this version does not know is skipped, as the server does.
    const ref = readRef(node.get("ref"));
    if (ref) nodes.push({ key, ref, position: readPosition(node.get("position")) ?? { x: 0, y: 0 } });
  }
  const known = new Set(nodes.map((node) => node.key));
  const edges: FlowDocEdge[] = [];
  for (const [key, edge] of edgesMap(doc).entries()) {
    const fromNode = asString(edge.get("fromNode"));
    const toNode = asString(edge.get("toNode"));
    const connectionId = asString(edge.get("connectionId"));
    if (fromNode && toNode && known.has(fromNode) && known.has(toNode)) {
      edges.push({ key, fromNode, toNode, ...(connectionId ? { connectionId } : {}) });
    }
  }
  return { nodes, edges };
}
