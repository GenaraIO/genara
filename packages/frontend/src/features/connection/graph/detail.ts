import type { ElementTypeName } from "@core/schemas/flow";
import { nodeLookup, type End, type Graph, type Link, type LinkKind, type Scope } from "./model";

/** One service or external tool from the inside: who calls in on the left, itself in the middle, what it uses on the right. */

export type Side = "in" | "own" | "out";
export type DetailRow = {
  key: string;
  side: Side;
  /** The element, or the event a call travels as. */
  end: End;
  /** With an event: who sends it (left) or what it starts (right). */
  far: End[];
  links: Link[];
  x: number;
  y: number;
  w: number;
  h: number;
};
export type DetailBox = { key: string; side: Side; x: number; y: number; w: number; h: number } & (
  // Carries its own name: what is open in the middle, the workload, service or tool it leads to on the sides.
  | { type: "service" | "externalTool"; name: string; nodeId?: string }
  | { type: Exclude<ElementTypeName, "externalTool"> }
);
type BoxKind = { type: "service" | "externalTool"; name: string; nodeId?: string } | { type: Exclude<ElementTypeName, "externalTool"> };
export type DetailLine = { key: string; kind: LinkKind; path: string; links: Link[] };
/** The row that stands for the elements nothing calls and that use nothing. */
export type DetailFold = { x: number; y: number; w: number; h: number; count: number; open: boolean };
export type Detail = { boxes: DetailBox[]; rows: DetailRow[]; lines: DetailLine[]; fold?: DetailFold; columns: Record<Side, number>; width: number; height: number };

export const HEAD_HEIGHT = 34;
const TOP = 46;
const ROW = 30;
const ROW_WITH_EVENT = 42;
const PAD = 24;
const SIDE_WIDTH = 256;
const OWN_WIDTH = 330;
/** Free on the left of the middle cards, for the calls that stay inside. */
const GUTTER = 26;
const WIDTH = 1060;
/** Fewer unused elements than this just stand there. */
const FOLD_FROM = 4;
const GROUP_ORDER: DetailBox["type"][] = ["service", "externalTool", "actor", "cronJob", "database", "event", "endpoint", "function"];

/** Every link with an end in what is open, by the side it is drawn on. */
export function splitLinks(graph: Graph, links: Link[], scope: Scope): Record<Side, Link[]> {
  const nodeOf = nodeLookup(graph, scope.inside);
  const sides: Record<Side, Link[]> = { in: [], own: [], out: [] };
  for (const link of links) {
    const from = nodeOf(link.from) === scope.id;
    const to = nodeOf(link.to) === scope.id;
    if (from && to) sides.own.push(link);
    else if (to) sides.in.push(link);
    else if (from) sides.out.push(link);
  }
  return sides;
}

export function buildDetail(graph: Graph, links: Link[], scope: Scope, showUnused = false): Detail {
  const nodeOf = nodeLookup(graph, scope.inside);
  const sides = splitLinks(graph, links, scope);
  const columns: Record<Side, number> = { in: PAD, own: Math.round((WIDTH - OWN_WIDTH) / 2), out: WIDTH - PAD - SIDE_WIDTH };
  const names = new Map([...graph.workloads, ...graph.tools, ...graph.services].map((entry) => [entry.id, entry.name]));
  const boxes: DetailBox[] = [];
  const rows: DetailRow[] = [];
  let fold: DetailFold | undefined;

  const buildColumn = (side: "in" | "out"): number => {
    const groups = new Map<string, { box: BoxKind; rows: Map<string, DetailRow> }>();
    for (const link of sides[side]) {
      const far = side === "in" ? link.from : link.to;
      const nodeId = nodeOf(far);
      const groupKey = nodeId ?? far.type;
      const entry = groups.get(groupKey) ?? {
        box: nodeId !== undefined ? { type: far.type === "externalTool" ? "externalTool" : "service", name: names.get(nodeId) ?? far.label, nodeId } : ({ type: far.type } as BoxKind),
        rows: new Map<string, DetailRow>(),
      };
      groups.set(groupKey, entry);
      // An event is one row on the way in; on the way out it is one per element it starts.
      const rowKey = `${side} ${link.via ? (side === "in" ? link.via.key : `${link.via.key}>${far.key}`) : far.key}`;
      const row = entry.rows.get(rowKey) ?? { key: rowKey, side, end: link.via ?? far, far: [], links: [], x: columns[side] + 6, y: 0, w: SIDE_WIDTH - 12, h: link.via ? ROW_WITH_EVENT : ROW };
      if (link.via && !row.far.some((end) => end.key === far.key)) row.far.push(far);
      row.links.push(link);
      entry.rows.set(rowKey, row);
    }
    let y = TOP;
    // Other workloads first, then the tools and what else is outside.
    for (const [key, entry] of [...groups].sort(([, a], [, b]) => GROUP_ORDER.indexOf(a.box.type) - GROUP_ORDER.indexOf(b.box.type))) {
      const top = y;
      y += HEAD_HEIGHT;
      for (const row of entry.rows.values()) {
        row.y = y;
        rows.push(row);
        y += row.h;
      }
      y += 7;
      boxes.push({ key: `${side} ${key}`, side, x: columns[side], y: top, w: SIDE_WIDTH, h: y - top, ...entry.box });
      y += 14;
    }
    return y;
  };

  const heights = [buildColumn("in"), buildColumn("out")];
  let y = TOP;
  for (const service of scope.services) {
    const top = y;
    y += HEAD_HEIGHT;
    const place = (end: End) => {
      rows.push({ key: end.key, side: "own", end, far: [], links: links.filter((link) => link.from.key === end.key || link.to.key === end.key), x: columns.own + GUTTER, y, w: OWN_WIDTH - GUTTER - 6, h: ROW });
      y += ROW;
    };
    const inUse = new Set([...sides.in, ...sides.own, ...sides.out].flatMap((link) => [link.from.key, link.to.key]));
    const unused = service.elements.filter((end) => !inUse.has(end.key));
    const folds = unused.length >= FOLD_FROM;
    service.elements.filter((end) => !folds || inUse.has(end.key)).forEach(place);
    if (folds) {
      fold = { x: columns.own + GUTTER, y, w: OWN_WIDTH - GUTTER - 6, h: ROW, count: unused.length, open: showUnused };
      y += ROW;
      if (showUnused) unused.forEach(place);
    }
    y += 9;
    boxes.push({ key: `own ${service.id}`, side: "own", x: columns.own, y: top, w: OWN_WIDTH, h: y - top, type: scope.kind === "tool" ? "externalTool" : "service", name: service.name });
    y += 12;
  }

  const middle = (row: DetailRow) => row.y + row.h / 2;
  const own = new Map(rows.filter((row) => row.side === "own").map((row) => [row.end.key, row]));
  const outer = new Map(rows.filter((row) => row.side !== "own").flatMap((row) => row.links.map((link) => [link, row] as const)));
  const lines = new Map<string, DetailLine>();
  const draw = (link: Link, path: string) => {
    const line = lines.get(path) ?? { key: path, kind: link.kind, path, links: [] };
    line.links.push(link);
    lines.set(path, line);
  };
  const curve = (ax: number, ay: number, bx: number, by: number) => `M${ax},${ay} C${(ax + bx) / 2},${ay} ${(ax + bx) / 2},${by} ${bx},${by}`;
  for (const link of sides.in) draw(link, curve(columns.in + SIDE_WIDTH, middle(outer.get(link)!), columns.own, middle(own.get(link.to.key)!)));
  for (const link of sides.out) draw(link, curve(columns.own + OWN_WIDTH, middle(own.get(link.from.key)!), columns.out, middle(outer.get(link)!)));
  for (const link of sides.own) {
    const from = middle(own.get(link.from.key)!);
    const to = middle(own.get(link.to.key)!);
    const x = columns.own + GUTTER;
    const bend = Math.min(GUTTER, 11 + Math.abs(to - from) / 12);
    draw(link, link.from.key === link.to.key ? `M${x},${from - 7} C${x - 18},${from - 7} ${x - 18},${from + 7} ${x},${from + 7}` : `M${x},${from} C${x - bend},${from} ${x - bend},${to} ${x},${to}`);
  }
  return { boxes, rows, lines: [...lines.values()], ...(fold ? { fold } : {}), columns, width: WIDTH, height: Math.max(...heights, y) };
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
