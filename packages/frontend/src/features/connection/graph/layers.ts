/** Which column every card stands in: callers left of what they call, and every line over as few columns as it can. */

export type Span = { from: string; to: string };
type Line = { id: string; a: string; b: string };

const collect = <T,>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

/** Turns the lines that lead back into the way already walked, starting at what nobody calls. */
export function turnBackward(ids: string[], lines: Line[]): Map<string, Span> {
  const out = collect(lines, (line) => line.a);
  const incoming = new Set(lines.map((line) => line.b));
  const spans = new Map<string, Span>();
  const state = new Map<string, "open" | "done">();
  const visit = (start: string) => {
    if (state.has(start)) return;
    const stack = [{ id: start, next: 0 }];
    state.set(start, "open");
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const line = (out.get(top.id) ?? [])[top.next];
      if (!line) {
        state.set(top.id, "done");
        stack.pop();
        continue;
      }
      top.next += 1;
      const seen = state.get(line.b);
      spans.set(line.id, seen === "open" ? { from: line.b, to: line.a } : { from: line.a, to: line.b });
      if (seen) continue;
      state.set(line.b, "open");
      stack.push({ id: line.b, next: 0 });
    }
  };
  for (const id of ids) if (!incoming.has(id)) visit(id);
  for (const id of ids) visit(id);
  return spans;
}

/** Turns as few lines as it can find (Eades, Lin and Smyth): who calls more than it is called stands further left. */
export function turnFewest(ids: string[], lines: Line[]): Map<string, Span> {
  const out = collect(lines, (line) => line.a);
  const into = collect(lines, (line) => line.b);
  const outs = new Map(ids.map((id) => [id, out.get(id)?.length ?? 0]));
  const ins = new Map(ids.map((id) => [id, into.get(id)?.length ?? 0]));
  const left = new Set(ids);
  const first: string[] = [];
  const last: string[] = [];
  const take = (id: string, end: string[]) => {
    left.delete(id);
    end.push(id);
    for (const line of out.get(id) ?? []) ins.set(line.b, ins.get(line.b)! - 1);
    for (const line of into.get(id) ?? []) outs.set(line.a, outs.get(line.a)! - 1);
  };
  while (left.size > 0) {
    const all = [...left];
    const sink = all.find((id) => outs.get(id) === 0);
    const source = all.find((id) => ins.get(id) === 0);
    if (sink !== undefined) take(sink, last);
    else if (source !== undefined) take(source, first);
    else take(all.reduce((best, id) => (outs.get(id)! - ins.get(id)! > outs.get(best)! - ins.get(best)! ? id : best)), first);
  }
  const at = new Map([...first, ...last.reverse()].map((id, i) => [id, i]));
  return new Map(lines.map((line) => [line.id, at.get(line.a)! < at.get(line.b)! ? { from: line.a, to: line.b } : { from: line.b, to: line.a }]));
}

function longestPath(ids: string[], spans: Span[]): Map<string, number> {
  const from = collect(spans, (span) => span.from);
  const open = new Map(ids.map((id) => [id, 0]));
  for (const span of spans) open.set(span.to, open.get(span.to)! + 1);
  const layerOf = new Map(ids.map((id) => [id, 0]));
  const order = ids.filter((id) => open.get(id) === 0);
  for (let i = 0; i < order.length; i += 1) {
    for (const span of from.get(order[i]!) ?? []) {
      layerOf.set(span.to, Math.max(layerOf.get(span.to)!, layerOf.get(order[i]!)! + 1));
      open.set(span.to, open.get(span.to)! - 1);
      if (open.get(span.to) === 0) order.push(span.to);
    }
  }
  return layerOf;
}

/**
 * The columns in which the lines together are shortest: the network simplex of Gansner, Koutsofios, North and Vo. A
 * tree of lines as short as they can be holds the cards; a line of it that would rather be longer lets one half of the
 * tree move, until none would. The cards have to hang together.
 */
export function assignLayers(ids: string[], spans: Span[]): Map<string, number> {
  const layerOf = longestPath(ids, spans);
  const slack = (span: Span) => layerOf.get(span.to)! - layerOf.get(span.from)! - 1;

  // The tree grows line by line; the nearest card that is not in it moves the whole of it closer.
  const inTree = new Set([ids[0]!]);
  const tree = new Set<Span>();
  while (inTree.size < ids.length) {
    let next: Span | undefined;
    for (const span of spans) if (inTree.has(span.from) !== inTree.has(span.to) && (!next || slack(span) < slack(next))) next = span;
    if (!next) break;
    const shift = inTree.has(next.from) ? slack(next) : -slack(next);
    if (shift !== 0) for (const id of inTree) layerOf.set(id, layerOf.get(id)! + shift);
    tree.add(next);
    inTree.add(next.from).add(next.to);
  }

  // How many lines more lead into a card than out of it: what moving it one column to the right costs.
  const cost = new Map(ids.map((id) => [id, 0]));
  for (const span of spans) {
    cost.set(span.from, cost.get(span.from)! - 1);
    cost.set(span.to, cost.get(span.to)! + 1);
  }
  const beyond = (cut: Span): Set<string> => {
    const near = new Map<string, string[]>();
    const join = (a: string, b: string) => void (near.get(a)?.push(b) ?? near.set(a, [b]));
    for (const span of tree) {
      if (span === cut) continue;
      join(span.from, span.to);
      join(span.to, span.from);
    }
    const side = new Set([cut.to]);
    for (const id of side) for (const other of near.get(id) ?? []) side.add(other);
    return side;
  };
  for (let step = 0; step < 4 * spans.length; step += 1) {
    let moved = false;
    for (const cut of [...tree]) {
      const side = beyond(cut);
      let gain = 0;
      for (const id of side) gain -= cost.get(id)!;
      if (gain <= 0) continue;
      // The half behind the line moves right, until another line out of it is as short as it can be.
      let next: Span | undefined;
      for (const span of spans) if (side.has(span.from) && !side.has(span.to) && (!next || slack(span) < slack(next))) next = span;
      if (!next) continue;
      const shift = slack(next);
      for (const id of side) layerOf.set(id, layerOf.get(id)! + shift);
      tree.delete(cut);
      tree.add(next);
      moved = true;
    }
    if (!moved) break;
  }
  const first = Math.min(...layerOf.values());
  return new Map([...layerOf].map(([id, layer]) => [id, layer - first]));
}
