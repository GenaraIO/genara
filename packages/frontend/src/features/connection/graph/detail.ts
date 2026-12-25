import type { ElementTypeName } from "@core/schemas/flow";
import { spread } from "@/features/graph/layout";
import { linksOf, nodeLookup, type End, type Graph, type Link, type LinkKind, type Scope } from "@/features/graph/model";
import { orderColumns } from "@/features/graph/order";
import { bracketRoute, sideRoute, type Box } from "@/features/graph/route";

/** One service or external tool from the inside: who calls in on the left, itself in the middle, what it uses on the right. */

export type Side = "in" | "own" | "out";
/** One line of a box; `y` counts from the top of the box. */
export type DetailRow = {
  key: string;
  side: Side;
  end: End;
  /** Of an event: who sends it (left) or who receives it (right). */
  far: End[];
  links: Link[];
  y: number;
  h: number;
};
/** Carries its own name: what is open in the middle, the workload, service or tool it leads to on the sides. */
type BoxHead = { type: "service" | "externalTool"; name: string; nodeId?: string } | { type: Exclude<ElementTypeName, "externalTool"> };
/** The row that stands for the elements nothing calls and that use nothing. */
export type DetailFold = { y: number; h: number; count: number; open: boolean };
export type DetailBox = Box & { key: string; side: Side; head: BoxHead; rows: DetailRow[]; fold?: DetailFold; /** Free left of the rows, for the calls that stay inside. */ gutter: number };
type LineEnd = { box: string; row: string; y: number };
/** From row to row; `reach` is how far a call that stays inside goes out to the left. */
export type DetailLine = { key: string; kind: LinkKind; links: Link[]; from: LineEnd; to: LineEnd; reach?: number };
export type Detail = { boxes: DetailBox[]; lines: DetailLine[]; width: number; height: number };

const HEAD_HEIGHT = 34;
const TOP = 46;
const ROW = 30;
const ROW_WITH_FAR = 42;
const PAD = 24;
const SIDE_WIDTH = 256;
const OWN_WIDTH = 304;
const COLUMN_GAP = 140;
const BOX_GAP = 14;
/** Fewer unused elements than this just stand there. */
const FOLD_FROM = 4;
const EDGE = 6;
/** How far the innermost call inside goes out, and how much further every next one. */
const REACH = 19;
const LANE = 9;
const MAX_LANES = 8;
/** Between the call that comes in and the one that goes out of the same row. */
const SPLIT = 5;

/** Every link with an end in what is open, by the side it is drawn on; an event it sends itself stands on both. */
function splitLinks(graph: Graph, links: Link[], scope: Scope): Record<Side, Link[]> {
  const nodeOf = nodeLookup(graph, scope.inside);
  const sides: Record<Side, Link[]> = { in: [], own: [], out: [] };
  for (const link of linksOf(graph, links, scope)) {
    const from = nodeOf(link.from) === scope.id;
    const to = nodeOf(link.to) === scope.id;
    if (from && to && !link.via) sides.own.push(link);
    else {
      if (to) sides.in.push(link);
      if (from) sides.out.push(link);
    }
  }
  return sides;
}

type Lane = { from: number; to: number; reach: number };

/** A lane left of the rows for everyone who calls inside, the short ways nearest to the rows. */
function assignLanes(calls: [number, number][]): { reachOf: (caller: number) => number; gutter: number } {
  const spans = new Map<number, Lane>();
  for (const [from, to] of calls) {
    const span = spans.get(from) ?? { from, to: from, reach: 0 };
    spans.set(from, { ...span, from: Math.min(span.from, to), to: Math.max(span.to, to) });
  }
  const lanes: Lane[][] = [];
  for (const span of [...spans.values()].sort((a, b) => a.to - a.from - (b.to - b.from))) {
    const free = lanes.findIndex((lane) => lane.every((other) => other.to < span.from || span.to < other.from));
    const at = Math.min(free < 0 ? lanes.length : free, MAX_LANES - 1);
    (lanes[at] ??= []).push(span);
    span.reach = REACH + at * LANE;
  }
  return { reachOf: (caller) => spans.get(caller)!.reach, gutter: lanes.length > 0 ? REACH + lanes.length * LANE : EDGE };
}

export function buildDetail(graph: Graph, links: Link[], scope: Scope, showUnused = false): Detail {
  const nodeOf = nodeLookup(graph, scope.inside);
  const sides = splitLinks(graph, links, scope);
  const names = new Map([...graph.workloads, ...graph.tools, ...graph.services].map((entry) => [entry.id, entry.name]));

  type Group = { head: BoxHead; rows: Map<string, DetailRow> };
  const groups = { in: new Map<string, Group>(), out: new Map<string, Group>() };
  const outer: { side: "in" | "out"; own: string; row: DetailRow; link: Link }[] = [];
  for (const side of ["in", "out"] as const) {
    for (const link of sides[side]) {
      const [far, own] = side === "in" ? [link.from, link.to] : [link.to, link.from];
      const end = link.via ?? far;
      const nodeId = nodeOf(end);
      const groupKey = `${side} ${nodeId ?? end.type}`;
      const head: BoxHead = nodeId !== undefined ? { type: end.type === "externalTool" ? "externalTool" : "service", name: names.get(nodeId) ?? end.label, nodeId } : { type: end.type as Exclude<ElementTypeName, "externalTool"> };
      const entry = groups[side].get(groupKey) ?? { head, rows: new Map<string, DetailRow>() };
      groups[side].set(groupKey, entry);
      const row = entry.rows.get(end.key) ?? { key: `${side} ${end.key}`, side, end, far: [], links: [], y: 0, h: ROW };
      if (link.via && !row.far.some((other) => other.key === far.key)) row.far.push(far);
      if (link.via) row.h = ROW_WITH_FAR;
      row.links.push(link);
      entry.rows.set(end.key, row);
      outer.push({ side, own: own.key, row, link });
    }
  }

  const elements = scope.services.flatMap((service) => service.elements);
  const inUse = new Set([...outer.map((entry) => entry.own), ...sides.own.flatMap((link) => [link.from.key, link.to.key])]);
  const inner = sides.own.map((link) => [link.from.key, link.to.key] as const);
  const rowsOf = (side: "in" | "out") => [...groups[side].values()].map((entry) => [...entry.rows.values()].map((row) => row.key));
  const [inOrder, ownOrder, outOrder] = orderColumns(
    [rowsOf("in"), [elements.filter((end) => inUse.has(end.key)).map((end) => end.key)], rowsOf("out")],
    outer.map(({ side, own, row }): [string, string] => (side === "in" ? [row.key, own] : [own, row.key])),
    inner,
  );

  // The middle: what is in use in the order found, what is not below it.
  const byKey = new Map(elements.map((end) => [end.key, end]));
  const unused = elements.filter((end) => !inUse.has(end.key));
  const folds = unused.length >= FOLD_FROM;
  let y = HEAD_HEIGHT;
  const place = (end: End): DetailRow => {
    const row: DetailRow = { key: end.key, side: "own", end, far: [], links: links.filter((link) => link.from.key === end.key || link.to.key === end.key), y, h: ROW };
    y += ROW;
    return row;
  };
  const used = ownOrder!.flat().map((key) => place(byKey.get(key)!));
  const fold = folds ? { y, h: ROW, count: unused.length, open: showUnused } : undefined;
  if (fold) y += ROW;
  const ownRows = [...used, ...(!folds || showUnused ? unused.map(place) : [])];
  const middle = (row: DetailRow) => row.y + row.h / 2;
  const ownRow = new Map(ownRows.map((row) => [row.key, row]));
  const index = new Map(used.map((row, at) => [row.key, at]));
  const { reachOf, gutter } = assignLanes(inner.map(([from, to]) => [index.get(from)!, index.get(to)!]));
  const x = { in: PAD, own: PAD + SIDE_WIDTH + COLUMN_GAP, out: PAD + SIDE_WIDTH + 2 * COLUMN_GAP + OWN_WIDTH + gutter };
  const ownKey = `own ${scope.id}`;
  const own: DetailBox = {
    key: ownKey,
    side: "own",
    head: { type: scope.kind === "tool" ? "externalTool" : "service", name: scope.services[0]?.name ?? scope.name },
    x: x.own,
    y: 0,
    w: OWN_WIDTH + gutter,
    h: y + EDGE + 2,
    gutter,
    rows: ownRows,
    ...(fold ? { fold } : {}),
  };

  // The sides: every box as near as it gets to the rows it talks to.
  const buildSide = (side: "in" | "out", order: string[][]): DetailBox[] => {
    const rowByKey = new Map([...groups[side].values()].flatMap((entry) => [...entry.rows.values()]).map((row) => [row.key, row]));
    const headOf = new Map([...groups[side]].flatMap(([key, entry]) => [...entry.rows.values()].map((row) => [row.key, { key, head: entry.head }] as const)));
    const boxes = order.map((keys): DetailBox => {
      let at = HEAD_HEIGHT;
      const rows = keys.map((key) => {
        const row = rowByKey.get(key)!;
        row.y = at;
        at += row.h;
        return row;
      });
      return { ...headOf.get(keys[0]!)!, side, x: x[side], y: 0, w: SIDE_WIDTH, h: at + EDGE + 1, gutter: EDGE, rows };
    });
    const wanted = boxes.map((box) => {
      const pulls = outer.filter((entry) => entry.side === side && box.rows.includes(entry.row)).map((entry) => middle(ownRow.get(entry.own)!) - middle(entry.row));
      return pulls.reduce((sum, value) => sum + value, 0) / pulls.length;
    });
    const placed = spread(wanted, boxes.slice(0, -1).map((box) => box.h + BOX_GAP));
    return boxes.map((box, at) => ({ ...box, y: placed[at]! }));
  };
  const boxes = [...buildSide("in", inOrder!), own, ...buildSide("out", outOrder!)];
  const lift = TOP - Math.min(...boxes.map((box) => box.y));
  for (const box of boxes) box.y += lift;

  const boxOf = new Map(boxes.flatMap((box) => box.rows.map((row) => [row.key, box.key] as const)));
  const lines = new Map<string, DetailLine>();
  const draw = (link: Link, from: LineEnd, to: LineEnd, reach?: number) => {
    const key = `${from.row}>${to.row}`;
    const line = lines.get(key) ?? { key, kind: link.kind, links: [], from, to, ...(reach === undefined ? {} : { reach }) };
    line.links.push(link);
    lines.set(key, line);
  };
  const endAt = (row: DetailRow, shift = 0): LineEnd => ({ box: boxOf.get(row.key)!, row: row.key, y: middle(row) + shift });
  for (const { side, own: key, row, link } of outer) {
    const ownEnd = endAt(ownRow.get(key)!);
    if (side === "in") draw(link, endAt(row), ownEnd);
    else draw(link, ownEnd, endAt(row));
  }
  const callers = new Set(inner.map(([from]) => from));
  const called = new Set(inner.map(([, to]) => to));
  const both = (key: string) => (callers.has(key) && called.has(key) ? SPLIT : 0);
  for (const link of sides.own) {
    const [from, to] = [link.from.key, link.to.key];
    draw(link, endAt(ownRow.get(from)!, both(from)), endAt(ownRow.get(to)!, -both(to)), reachOf(index.get(from)!));
  }
  return { boxes, lines: [...lines.values()], width: x.out + SIDE_WIDTH + PAD, height: Math.max(...boxes.map((box) => box.y + box.h)) + PAD };
}

/** The way of a line with its boxes where they stand now. */
export function linePath(line: DetailLine, boxes: ReadonlyMap<string, DetailBox>): string {
  const from = boxes.get(line.from.box)!;
  const to = boxes.get(line.to.box)!;
  if (line.reach !== undefined) return bracketRoute(from.x + from.gutter, from.y + line.from.y, from.y + line.to.y, line.reach);
  return sideRoute(from, from.y + line.from.y, to, to.y + line.to.y);
}

/** What calls the element, and everything that follows from it inside what is open. */
export function traceLinks(graph: Graph, links: Link[], scope: Scope, key: string): Set<Link> {
  const nodeOf = nodeLookup(graph, scope.inside);
  const byCaller = new Map<string, Link[]>();
  for (const link of links) byCaller.set(link.from.key, [...(byCaller.get(link.from.key) ?? []), link]);
  const lit = new Set(links.filter((link) => link.to.key === key));
  const seen = new Set([key]);
  const queue = [key];
  while (queue.length > 0) {
    for (const link of byCaller.get(queue.shift()!) ?? []) {
      lit.add(link);
      if (nodeOf(link.to) !== scope.id || seen.has(link.to.key)) continue;
      seen.add(link.to.key);
      queue.push(link.to.key);
    }
  }
  return lit;
}
