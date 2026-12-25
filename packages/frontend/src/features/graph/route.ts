/** The way of a line between two boxes, wherever they stand. */

export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };
export type Route = { path: string; label: Point };

const PORT_GAP = 18;
/** Closer than this, a line does not fit between two boxes. */
const NARROW = 24;
const CORNER = 7;

/** The space some boxes take. */
export function boundsOf(boxes: Iterable<Box>): { x: number; y: number; width: number; height: number } {
  const all = [...boxes];
  const x = Math.min(...all.map((box) => box.x));
  const y = Math.min(...all.map((box) => box.y));
  return { x, y, width: Math.max(...all.map((box) => box.x + box.w)) - x, height: Math.max(...all.map((box) => box.y + box.h)) - y };
}

const across = (a: Point, b: Point): string => {
  const middle = (a.x + b.x) / 2;
  return `M${a.x},${a.y} C${middle},${a.y} ${middle},${b.y} ${b.x},${b.y}`;
};
const down = (a: Point, b: Point): string => {
  const middle = (a.y + b.y) / 2;
  return `M${a.x},${a.y} C${a.x},${middle} ${b.x},${middle} ${b.x},${b.y}`;
};

/** From a height of one box to a height of another: over the sides that face each other, else out and back on the right. */
export function sideRoute(from: Box, fromY: number, to: Box, toY: number): string {
  const [left, right] = [from.x, from.x + from.w];
  if (to.x - right >= NARROW) return across({ x: right, y: fromY }, { x: to.x, y: toY });
  if (left - (to.x + to.w) >= NARROW) return across({ x: left, y: fromY }, { x: to.x + to.w, y: toY });
  const out = Math.max(right, to.x + to.w) + 60;
  return `M${right},${fromY} C${out},${fromY} ${out},${toY} ${to.x + to.w},${toY}`;
}

/** Out to the left of a list, along it, and back in with round corners; straight into the arrow head. */
export function bracketRoute(x: number, fromY: number, toY: number, reach: number): string {
  const corner = Math.min(CORNER, Math.abs(toY - fromY) / 2);
  const turn = toY > fromY ? corner : -corner;
  const lane = x - reach;
  return `M${x},${fromY} L${lane + corner},${fromY} Q${lane},${fromY} ${lane},${fromY + turn} L${lane},${toY - turn} Q${lane},${toY} ${lane + corner},${toY} L${x},${toY}`;
}

type Side = "left" | "right" | "top" | "bottom";
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** Which side of `a` looks at `b`. */
function sideTowards(a: Box, b: Box): Side {
  const beside = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const above = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (beside >= above || beside >= NARROW) return b.x + b.w / 2 >= a.x + a.w / 2 ? "right" : "left";
  return b.y + b.h / 2 >= a.y + a.h / 2 ? "bottom" : "top";
}

/** Straight from card to card; the ends of the lines spread along a side in the order of where they go. */
export function cardRoutes(boxes: ReadonlyMap<string, Box>, lines: { id: string; a: string; b: string }[]): Map<string, Route> {
  type End = { line: string; box: Box; side: Side; other: Point };
  const sides = new Map<string, End[]>();
  const ends: { id: string; a: End; b: End }[] = [];
  const center = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  for (const { id, a, b } of lines) {
    const [from, to] = [boxes.get(a)!, boxes.get(b)!];
    const side = sideTowards(from, to);
    const end = { id, a: { line: id, box: from, side, other: center(to) }, b: { line: id, box: to, side: OPPOSITE[side], other: center(from) } };
    ends.push(end);
    for (const [node, entry] of [[a, end.a], [b, end.b]] as const) {
      const key = `${entry.side} ${node}`;
      sides.set(key, [...(sides.get(key) ?? []), entry]);
    }
  }
  const ports = new Map<End, Point>();
  for (const list of sides.values()) {
    const { box, side } = list[0]!;
    const level = side === "left" || side === "right";
    const gap = Math.min(PORT_GAP, ((level ? box.h : box.w) - 18) / Math.max(1, list.length - 1));
    list
      .sort((a, b) => (level ? a.other.y - b.other.y : a.other.x - b.other.x))
      .forEach((end, i) => {
        const along = (i - (list.length - 1) / 2) * gap;
        const middle = center(box);
        ports.set(end, level ? { x: side === "left" ? box.x : box.x + box.w, y: middle.y + along } : { x: middle.x + along, y: side === "top" ? box.y : box.y + box.h });
      });
  }
  return new Map(
    ends.map(({ id, a, b }) => {
      const [from, to] = [ports.get(a)!, ports.get(b)!];
      const path = a.side === "left" || a.side === "right" ? across(from, to) : down(from, to);
      return [id, { path, label: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } }];
    }),
  );
}
