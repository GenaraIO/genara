/** Places the workload graph by itself: callers left of what they call, few crossings, every line around the cards. */

export type LayoutNode = { id: string; w: number; h: number };
/** `label`: the width of the sign on the line; the columns around it move apart until it fits. */
export type LayoutEdge = { id: string; a: string; b: string; label?: number };
export type Point = { x: number; y: number };
export type Route = { path: string; label: Point };
export type Layout = { positions: Map<string, Point>; routes: Map<string, Route>; width: number; height: number };

const COLUMN_GAP = 112;
const ROW_GAP = 34;
const PART_GAP = 56;
/** What a line keeps free where it passes a column. */
const LANE = 14;
const PORT_GAP = 18;
const LABEL_GAP = 28;
/** What stays free on each side of a sign. */
const LABEL_MARGIN = 14;
const SHELF_WIDTH = 1400;
const SWEEPS = 12;

type Slot = { key: string; layer: number; w: number; h: number; y: number; node?: LayoutNode };
type Span = { from: string; to: string };

const group = <T,>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

/** The connected parts, each with its nodes in the order given. */
function splitParts(nodes: LayoutNode[], edges: LayoutEdge[]): { nodes: LayoutNode[]; edges: LayoutEdge[] }[] {
  const parent = new Map(nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const edge of edges) parent.set(find(edge.a), find(edge.b));
  const edgesOf = group(edges, (edge) => find(edge.a));
  return [...group(nodes, (node) => find(node.id))].map(([root, members]) => ({ nodes: members, edges: edgesOf.get(root) ?? [] }));
}

/** The column of every node, and the edges turned so that each leads to a later column. */
function assignLayers(nodes: LayoutNode[], edges: LayoutEdge[]): { layerOf: Map<string, number>; spans: Map<string, Span> } {
  const out = group(edges, (edge) => edge.a);
  const incoming = new Set(edges.map((edge) => edge.b));
  const spans = new Map<string, Span>();
  const state = new Map<string, "open" | "done">();
  // Depth first without recursion: an edge back into the open path is turned, so a cycle keeps its columns.
  const visit = (start: string) => {
    if (state.has(start)) return;
    const stack = [{ id: start, next: 0 }];
    state.set(start, "open");
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const edge = (out.get(top.id) ?? [])[top.next];
      if (!edge) {
        state.set(top.id, "done");
        stack.pop();
        continue;
      }
      top.next += 1;
      const seen = state.get(edge.b);
      spans.set(edge.id, seen === "open" ? { from: edge.b, to: edge.a } : { from: edge.a, to: edge.b });
      if (seen) continue;
      state.set(edge.b, "open");
      stack.push({ id: edge.b, next: 0 });
    }
  };
  for (const node of nodes) if (!incoming.has(node.id)) visit(node.id);
  for (const node of nodes) visit(node.id);

  const all = [...spans.values()];
  const into = group(all, (span) => span.to);
  const from = group(all, (span) => span.from);
  const layerOf = new Map(nodes.map((node) => [node.id, 0]));
  // Longest path, in topological order.
  const open = new Map(nodes.map((node) => [node.id, into.get(node.id)?.length ?? 0]));
  const order = nodes.filter((node) => open.get(node.id) === 0).map((node) => node.id);
  for (let i = 0; i < order.length; i += 1) {
    for (const span of from.get(order[i]!) ?? []) {
      layerOf.set(span.to, Math.max(layerOf.get(span.to)!, layerOf.get(order[i]!)! + 1));
      open.set(span.to, open.get(span.to)! - 1);
      if (open.get(span.to) === 0) order.push(span.to);
    }
  }
  // Who is called by nobody stands right before the first it calls, not in a far first column.
  for (const id of [...order].reverse()) {
    const next = from.get(id);
    if (next && !into.has(id)) layerOf.set(id, Math.min(...next.map((span) => layerOf.get(span.to)!)) - 1);
  }
  return { layerOf, spans };
}

/** The nearest places to `wanted` that keep the order and the distances (least squares, pooled). */
export function spread(wanted: number[], distances: number[]): number[] {
  const offsets: number[] = [];
  wanted.forEach((_, i) => offsets.push(i === 0 ? 0 : offsets[i - 1]! + distances[i - 1]!));
  const blocks: { sum: number; count: number }[] = [];
  wanted.forEach((value, i) => {
    blocks.push({ sum: value - offsets[i]!, count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]!;
      const before = blocks[blocks.length - 2]!;
      if (before.sum / before.count <= last.sum / last.count) break;
      blocks.splice(-2, 2, { sum: before.sum + last.sum, count: before.count + last.count });
    }
  });
  return blocks.flatMap((block) => Array<number>(block.count).fill(block.sum / block.count)).map((base, i) => base + offsets[i]!);
}

function countCrossings(layers: Slot[][], right: Map<string, string[]>): number {
  let crossings = 0;
  for (let i = 0; i + 1 < layers.length; i += 1) {
    const rank = new Map(layers[i + 1]!.map((slot, at) => [slot.key, at]));
    const ends = layers[i]!.flatMap((slot) => (right.get(slot.key) ?? []).map((key) => rank.get(key)!).sort((a, b) => a - b));
    for (let a = 0; a < ends.length; a += 1) for (let b = a + 1; b < ends.length; b += 1) if (ends[a]! > ends[b]!) crossings += 1;
  }
  return crossings;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function layoutPart(nodes: LayoutNode[], edges: LayoutEdge[]): Layout {
  const { layerOf, spans } = assignLayers(nodes, edges);
  const first = Math.min(...layerOf.values());
  const slots = new Map<string, Slot>(nodes.map((node) => [node.id, { key: node.id, layer: layerOf.get(node.id)! - first, w: node.w, h: node.h, y: 0, node }]));
  // An edge over several columns gets a lane in each, so it runs between the cards and not under them.
  const chains = new Map<string, string[]>();
  for (const [id, span] of spans) {
    const chain = [span.from];
    for (let layer = slots.get(span.from)!.layer + 1; layer < slots.get(span.to)!.layer; layer += 1) {
      const key = `lane ${id} ${layer}`;
      slots.set(key, { key, layer, w: 0, h: LANE, y: 0 });
      chain.push(key);
    }
    chains.set(id, [...chain, span.to]);
  }
  const left = new Map<string, string[]>();
  const right = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, value: string) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const chain of chains.values()) {
    for (let i = 0; i + 1 < chain.length; i += 1) {
      add(right, chain[i]!, chain[i + 1]!);
      add(left, chain[i + 1]!, chain[i]!);
    }
  }

  let layers: Slot[][] = [];
  for (const slot of slots.values()) (layers[slot.layer] ??= []).push(slot);
  // Order: each column by the mean place of its neighbours, back and forth; the best order seen stays.
  let best = layers.map((layer) => [...layer]);
  let fewest = countCrossings(best, right);
  for (let sweep = 0; sweep < SWEEPS && fewest > 0; sweep += 1) {
    const forward = sweep % 2 === 0;
    const beside = forward ? left : right;
    const indexes = layers.map((_, i) => i);
    for (const i of forward ? indexes.slice(1) : indexes.slice(0, -1).reverse()) {
      const rank = new Map(layers[forward ? i - 1 : i + 1]!.map((slot, at) => [slot.key, at]));
      const weights = new Map(
        layers[i]!.map((slot, at) => {
          const ranks = (beside.get(slot.key) ?? []).flatMap((key) => rank.get(key) ?? []);
          return [slot.key, ranks.length > 0 ? mean(ranks) : at];
        }),
      );
      layers[i] = [...layers[i]!].sort((a, b) => weights.get(a.key)! - weights.get(b.key)!);
    }
    const crossings = countCrossings(layers, right);
    if (crossings < fewest) {
      fewest = crossings;
      best = layers.map((layer) => [...layer]);
    }
  }
  layers = best;

  // Height: every card as near as it gets to the cards it talks to.
  const distances = layers.map((layer) => layer.slice(1).map((slot, i) => (layer[i]!.h + slot.h) / 2 + ROW_GAP));
  const settle = (wantedOf: (slot: Slot) => number, i: number) => {
    const placed = spread(layers[i]!.map(wantedOf), distances[i]!);
    layers[i]!.forEach((slot, at) => (slot.y = placed[at]!));
  };
  layers.forEach((_, i) => settle(() => 0, i));
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    const indexes = layers.map((_, i) => i);
    for (const i of sweep % 2 === 0 ? indexes : indexes.reverse()) {
      settle((slot) => {
        const beside = [...(left.get(slot.key) ?? []), ...(right.get(slot.key) ?? [])];
        return beside.length > 0 ? mean(beside.map((key) => slots.get(key)!.y)) : slot.y;
      }, i);
    }
  }

  // The label sits in the gap in the middle of the way, half way between two columns.
  const labelGapOf = (id: string) => {
    const chain = chains.get(id)!;
    return slots.get(chain[0]!)!.layer + Math.floor((chain.length - 1) / 2);
  };
  const widths = layers.map((layer) => Math.max(...layer.map((slot) => slot.w)));
  const gaps = widths.map(() => COLUMN_GAP);
  for (const edge of edges) {
    const gap = labelGapOf(edge.id);
    gaps[gap] = Math.max(gaps[gap]!, (edge.label ?? 0) + 2 * LABEL_MARGIN);
  }
  const columns = widths.map((_, i) => widths.slice(0, i).reduce((sum, width, at) => sum + width + gaps[at]!, 0));
  const top = Math.min(...[...slots.values()].map((slot) => slot.y - slot.h / 2));
  const bottom = Math.max(...[...slots.values()].map((slot) => slot.y + slot.h / 2));
  for (const slot of slots.values()) slot.y -= top;
  const leftOf = (slot: Slot) => columns[slot.layer]! + (widths[slot.layer]! - slot.w) / 2;

  // The ends of the lines spread along the side of a card, in the order of where they go.
  const ports = new Map<string, number>();
  const place = (side: "from" | "to") => {
    const ends = [...chains].map(([id, chain]) => (side === "from" ? { id, own: chain[0]!, other: chain[1]! } : { id, own: chain[chain.length - 1]!, other: chain[chain.length - 2]! }));
    for (const [own, list] of group(ends, (end) => end.own)) {
      const slot = slots.get(own)!;
      const gap = Math.min(PORT_GAP, (slot.h - 18) / Math.max(1, list.length - 1));
      list
        .sort((a, b) => slots.get(a.other)!.y - slots.get(b.other)!.y)
        .forEach((end, i) => ports.set(`${side} ${end.id}`, slot.y + (i - (list.length - 1) / 2) * gap));
    }
  };
  place("from");
  place("to");

  const routes = new Map<string, Route>();
  const labels: { id: string; gap: number; x: number; y: number }[] = [];
  for (const [id, chain] of chains) {
    const from = slots.get(chain[0]!)!;
    const to = slots.get(chain[chain.length - 1]!)!;
    const points: Point[] = [{ x: leftOf(from) + from.w, y: ports.get(`from ${id}`)! }];
    for (const key of chain.slice(1, -1)) {
      const lane = slots.get(key)!;
      points.push({ x: columns[lane.layer]!, y: lane.y }, { x: columns[lane.layer]! + widths[lane.layer]!, y: lane.y });
    }
    points.push({ x: leftOf(to), y: ports.get(`to ${id}`)! });
    let path = `M${points[0]!.x},${points[0]!.y}`;
    for (let i = 1; i < points.length; i += 2) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const bend = (b.x - a.x) / 2;
      path += ` C${a.x + bend},${a.y} ${b.x - bend},${b.y} ${b.x},${b.y}`;
      if (points[i + 1]) path += ` L${points[i + 1]!.x},${points[i + 1]!.y}`;
    }
    const middle = Math.floor((chain.length - 1) / 2) * 2;
    const a = points[middle]!;
    const b = points[middle + 1]!;
    routes.set(id, { path, label: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } });
    labels.push({ id, gap: labelGapOf(id), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  for (const list of group(labels, (label) => String(label.gap)).values()) {
    list.sort((a, b) => a.y - b.y);
    const placed = spread(list.map((label) => label.y), list.slice(1).map(() => LABEL_GAP));
    list.forEach((label, i) => routes.set(label.id, { ...routes.get(label.id)!, label: { x: label.x, y: placed[i]! } }));
  }

  const positions = new Map(nodes.map((node) => [node.id, { x: leftOf(slots.get(node.id)!), y: slots.get(node.id)!.y - node.h / 2 }]));
  return { positions, routes, width: columns[columns.length - 1]! + widths[widths.length - 1]!, height: bottom - top };
}

const shiftPath = (path: string, dx: number, dy: number): string => path.replace(/(-?[\d.e-]+),(-?[\d.e-]+)/g, (_, x: string, y: string) => `${Number(x) + dx},${Number(y) + dy}`);

/** The whole graph: the connected parts beside and below each other, the largest first. */
export function layoutGraph(nodes: LayoutNode[], edges: LayoutEdge[]): Layout {
  const known = new Set(nodes.map((node) => node.id));
  const parts = splitParts(nodes, edges.filter((edge) => known.has(edge.a) && known.has(edge.b) && edge.a !== edge.b))
    .map(({ nodes: members, edges: own }) => layoutPart(members, own))
    .sort((a, b) => b.positions.size - a.positions.size);
  const layout: Layout = { positions: new Map(), routes: new Map(), width: 0, height: 0 };
  const limit = Math.max(SHELF_WIDTH, ...parts.map((part) => part.width));
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const part of parts) {
    if (x > 0 && x + part.width > limit) {
      y += shelf + PART_GAP;
      x = 0;
      shelf = 0;
    }
    for (const [id, at] of part.positions) layout.positions.set(id, { x: at.x + x, y: at.y + y });
    for (const [id, route] of part.routes) layout.routes.set(id, { path: shiftPath(route.path, x, y), label: { x: route.label.x + x, y: route.label.y + y } });
    layout.width = Math.max(layout.width, x + part.width);
    layout.height = Math.max(layout.height, y + part.height);
    x += part.width + PART_GAP;
    shelf = Math.max(shelf, part.height);
  }
  return layout;
}
