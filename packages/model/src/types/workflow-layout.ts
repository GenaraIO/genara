export const COLUMN_WIDTH = 280;
export const ROW_HEIGHT = 160;

export type LayoutPosition = { x: number; y: number };

/** Column = longest path from a start node, rows ordered by the mean row of the predecessors. */
export function layeredLayout(
  ids: readonly string[],
  edges: readonly (readonly [string, string])[],
): Map<string, LayoutPosition> {
  const known = new Set(ids);
  const incoming = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [from, to] of edges) {
    if (!known.has(from) || !known.has(to) || from === to) continue;
    incoming.get(to)!.push(from);
  }

  // DFS order with back edges dropped, so a cycle cannot push a column to infinity.
  const depth = new Map<string, number>();
  const onStack = new Set<string>();
  const visit = (id: string): number => {
    const cached = depth.get(id);
    if (cached !== undefined) return cached;
    onStack.add(id);
    let own = 0;
    for (const from of incoming.get(id)!) {
      if (!onStack.has(from)) own = Math.max(own, visit(from) + 1);
    }
    onStack.delete(id);
    depth.set(id, own);
    return own;
  };
  for (const id of ids) visit(id);

  const rowOf = new Map<string, number>();
  const columns = new Map<number, string[]>();
  for (const id of ids) {
    const column = depth.get(id)!;
    columns.set(column, [...(columns.get(column) ?? []), id]);
  }
  const positions = new Map<string, LayoutPosition>();
  for (const column of [...columns.keys()].sort((a, b) => a - b)) {
    const members = columns.get(column)!;
    const weight = (id: string) => {
      const rows = incoming
        .get(id)!
        .map((from) => rowOf.get(from))
        .filter((row) => row !== undefined);
      return rows.length === 0
        ? Number.POSITIVE_INFINITY
        : rows.reduce((a, b) => a + b, 0) / rows.length;
    };
    const ordered = members
      .map((id, index) => ({ id, index, weight: weight(id) }))
      .sort((a, b) => a.weight - b.weight || a.index - b.index);
    // A step stays level with its callers where that row is free, so a chain reads straight.
    let free = 0;
    for (const { id, weight: target } of ordered) {
      const row = Number.isFinite(target) ? Math.max(free, Math.round(target)) : free;
      free = row + 1;
      rowOf.set(id, row);
      positions.set(id, { x: column * COLUMN_WIDTH, y: row * ROW_HEIGHT });
    }
  }
  return positions;
}

/** A canvas as stored: elements and connectors by id. */
export type LayoutCanvas = {
  elements: Record<string, { position?: unknown }>;
  connectors: Record<string, { originId?: unknown; destinationId?: unknown }>;
};

const readPosition = (value: unknown): LayoutPosition | undefined => {
  const { x, y } = (value ?? {}) as { x?: unknown; y?: unknown };
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y) ? { x, y } : undefined;
};

/**
 * The canvas with a position for every element that has none: its column from the whole graph (caller left of callee),
 * its row below everything already drawn. An element that has a position keeps it.
 */
export function placeMissingPositions<C extends LayoutCanvas>(canvas: C): C {
  const ids = Object.keys(canvas.elements);
  const missing = ids.filter((id) => !readPosition(canvas.elements[id]!.position));
  if (missing.length === 0) return canvas;
  const placed = ids.flatMap((id) => readPosition(canvas.elements[id]!.position) ?? []);
  const row = placed.length === 0 ? 0 : Math.max(...placed.map((position) => position.y)) + ROW_HEIGHT;
  const edges = Object.values(canvas.connectors).map((connector) => [String(connector.originId), String(connector.destinationId)] as const);
  const columns = layeredLayout(ids, edges);
  // Rows from the new elements alone: drawn ones in the same column must not push them further down.
  const fresh = new Set(missing);
  const rows = layeredLayout(missing, edges.filter(([from, to]) => fresh.has(from) && fresh.has(to)));
  const elements = { ...canvas.elements };
  for (const id of missing) elements[id] = { ...elements[id]!, position: { x: columns.get(id)!.x, y: row + rows.get(id)!.y } };
  return { ...canvas, elements };
}
