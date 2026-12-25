import { pairAllowed, refKey } from "@genara-io/model";
import type { Edge, End, Graph, Scope } from "@/features/graph/model";
import { ELEMENT_SIZE } from "@/features/graph/layout";
import { endsOfNode, pairOf, type Way } from "@/features/graph/partners";
import type { Point } from "@/features/graph/route";
import { arrangeFlow } from "./arrange";
import { nextPosition } from "./canvas";
import type { ElementRef, FlowCanvasBody, FlowDocNode, FlowGraph } from "./doc";

/** What a flow is to show: elements, and which of them call which. */
export type FlowSeed = { refs: ElementRef[]; pairs: { from: ElementRef; to: ElementRef }[] };

/** What goes onto a canvas in one step. An edge names nodes of the canvas or of the step. */
export type FlowStep = { nodes: FlowDocNode[]; edges: { fromNode: string; toNode: string }[] };

const EMPTY: FlowGraph = { nodes: [], edges: [] };
const COLUMN_STEP = ELEMENT_SIZE.w + 110;
const ROW_STEP = ELEMENT_SIZE.h + 22;
const LONGEST_COLUMN = 10;

const uniqueRefs = (refs: ElementRef[]): ElementRef[] => [...new Map(refs.map((ref) => [refKey(ref), ref])).values()];

export function seedOfEdges(edges: readonly Edge[], ends: readonly End[] = []): FlowSeed {
  return {
    refs: uniqueRefs([...ends.map((end) => end.ref), ...edges.flatMap(({ from, to }) => [from.ref, to.ref])]),
    pairs: edges.map(({ from, to }) => ({ from: from.ref, to: to.ref })),
  };
}

/** What a flow about a node starts with: all its elements, and every connection they have. */
export function seedOfNode(graph: Graph, edges: readonly Edge[], scope: Pick<Scope, "id">): FlowSeed {
  const ends = endsOfNode(graph, scope.id);
  const keys = new Set(ends.map((end) => end.key));
  return seedOfEdges(
    edges.filter(({ from, to }) => keys.has(from.key) || keys.has(to.key)),
    ends,
  );
}

const overlaps = (a: Point, b: Point) => Math.abs(a.x - b.x) < ELEMENT_SIZE.w + 12 && Math.abs(a.y - b.y) < ELEMENT_SIZE.h + 8;

/** Places below each other from `start` on, past every card that stands there. */
function freePlaces(taken: readonly Point[], start: Point, count: number, direction: 1 | -1 = 1): Point[] {
  const places: Point[] = [];
  for (let i = 0; i < count; i++) {
    const place = { x: start.x + direction * Math.floor(i / LONGEST_COLUMN) * COLUMN_STEP, y: start.y };
    while ([...taken, ...places].some((other) => overlaps(place, other))) place.y += ROW_STEP;
    places.push(place);
  }
  return places;
}

function stepOf(graph: FlowGraph, fresh: ElementRef[], pairs: FlowSeed["pairs"], places: Point[]): FlowStep {
  const nodes = fresh.map((ref, i): FlowDocNode => ({ key: crypto.randomUUID(), ref, position: places[i]! }));
  // Of several boxes for one element, the one of this step, else the first.
  const keyOf = new Map([...nodes, ...graph.nodes].reverse().map((node) => [refKey(node.ref), node.key]));
  const drawn = new Set(graph.edges.map(({ fromNode, toNode }) => `${fromNode}>${toNode}`));
  const edges = pairs.flatMap(({ from, to }) => {
    const [fromNode, toNode] = [keyOf.get(refKey(from)), keyOf.get(refKey(to))];
    if (!fromNode || !toNode || fromNode === toNode || drawn.has(`${fromNode}>${toNode}`)) return [];
    drawn.add(`${fromNode}>${toNode}`);
    return [{ fromNode, toNode }];
  });
  return { nodes, edges };
}

/** Brings a seed onto a canvas: what the flow shows already stays the box it is. */
export function planSeed(graph: FlowGraph, { refs, pairs }: FlowSeed): FlowStep {
  const present = new Set(graph.nodes.map((node) => refKey(node.ref)));
  const fresh = uniqueRefs([...refs, ...pairs.flatMap(({ from, to }) => [from, to])]).filter((ref) => !present.has(refKey(ref)));
  return stepOf(graph, fresh, pairs, freePlaces(graph.nodes.map((node) => node.position), nextPosition(graph), fresh.length));
}

type AddOptions = {
  /** The boxes they are connected with, and on which side. */
  anchor?: { nodes: readonly string[]; way: Way };
  /** Where the line was let go. */
  drop?: Point;
  /** The connections of the project: without an anchor, those between the new boxes and the flow are drawn with them. */
  connections: readonly Pick<Edge, "from" | "to">[];
};

/** Beside an anchor, what the flow shows already is connected there. Without one it gets a box of its own. */
export function planAdd(graph: FlowGraph, refs: ElementRef[], { anchor, drop, connections }: AddOptions): FlowStep {
  const own = graph.nodes.filter((node) => anchor?.nodes.includes(node.key));
  const taken = graph.nodes.map((node) => node.position);
  if (!anchor || own.length === 0) {
    const picked = new Set(refs.map(refKey));
    const shown = new Set([...picked, ...graph.nodes.map((node) => refKey(node.ref))]);
    const pairs = connections.filter(({ from, to }) => shown.has(from.key) && shown.has(to.key) && (picked.has(from.key) || picked.has(to.key))).map(({ from, to }) => ({ from: from.ref, to: to.ref }));
    return stepOf(graph, refs, pairs, freePlaces(taken, nextPosition(graph), refs.length));
  }
  const { way } = anchor;
  const direction = way === "out" ? 1 : -1;
  const present = new Set(graph.nodes.map((node) => refKey(node.ref)));
  const fresh = refs.filter((ref) => !present.has(refKey(ref)));
  const [xs, ys] = [own.map((node) => node.position.x), own.map((node) => node.position.y)];
  const start = drop
    ? { x: way === "out" ? drop.x : drop.x - ELEMENT_SIZE.w, y: drop.y - ELEMENT_SIZE.h / 2 }
    : { x: Math[way === "out" ? "max" : "min"](...xs) + direction * COLUMN_STEP, y: (Math.min(...ys) + Math.max(...ys)) / 2 - (Math.min(fresh.length, LONGEST_COLUMN) - 1) * (ROW_STEP / 2) };
  const { nodes } = stepOf(graph, fresh, [], freePlaces(taken, start, fresh.length, direction));
  // By box, not by element: the anchor may be one of several boxes for its element.
  const keyOf = new Map([...nodes, ...graph.nodes].reverse().map((node) => [refKey(node.ref), node.key]));
  const edges = own.flatMap(({ key, ref: mine }) =>
    refs.flatMap((ref) => {
      const { from, to } = pairOf({ node: key, type: mine.type }, { node: keyOf.get(refKey(ref))!, type: ref.type }, way);
      return from.node !== to.node && pairAllowed(from.type, to.type) ? [{ fromNode: from.node, toNode: to.node }] : [];
    }),
  );
  return { nodes, edges };
}

/** A canvas with the step on it. */
export function withStep(canvas: FlowCanvasBody, step: FlowStep): FlowCanvasBody {
  return {
    nodes: { ...canvas.nodes, ...Object.fromEntries(step.nodes.map(({ key, ref, position }) => [key, { ref, position }])) },
    edges: { ...canvas.edges, ...Object.fromEntries(step.edges.map((edge) => [crypto.randomUUID(), edge])) },
  };
}

export const graphOfCanvas = (canvas: FlowCanvasBody): FlowGraph => ({
  nodes: Object.entries(canvas.nodes).map(([key, { ref, position }]) => ({ key, ref, position: position ?? { x: 0, y: 0 } })),
  edges: Object.entries(canvas.edges).map(([key, edge]) => ({ key, ...edge })),
});

/** The canvas of a new flow, every card in the place the connections graph would give it. */
export function canvasOfSeed(seed: FlowSeed): FlowCanvasBody {
  const canvas = withStep({ nodes: {}, edges: {} }, planSeed(EMPTY, seed));
  const { positions } = arrangeFlow(graphOfCanvas(canvas));
  return { ...canvas, nodes: Object.fromEntries(Object.entries(canvas.nodes).map(([key, node]) => [key, { ...node, position: positions.get(key) ?? node.position }])) };
}
