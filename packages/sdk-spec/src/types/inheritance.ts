// How a data type inherits the fields of its bases ("Based on"). One rule for the editor and the export.

export type InheritableField = {
  name: string;
  /** Compared to tell a conflict from a plain repeat; the caller decides what it holds (id or name). */
  type: string;
  isArray?: boolean;
};

export type InheritanceGraph<Field extends InheritableField> = {
  /** The fields a data type declares itself. */
  readFields: (dataTypeId: string) => readonly Field[];
  /** A data type's bases, highest priority first. */
  readBases: (dataTypeId: string) => readonly string[];
};

export type InheritedField<Field extends InheritableField> = {
  field: Field;
  /** The direct base the field reaches the type through. */
  via: string;
  /** The type that declares the field. */
  declaredIn: string;
};

export type ShadowedField<Field extends InheritableField> =
  InheritedField<Field> & {
    /** Who keeps the name: the type's own field, or an inherited field from a base higher in the list. */
    winner:
      { kind: "own" } | { kind: "inherited"; via: string; declaredIn: string };
    /** The two definitions differ in type or array-ness; an identical repeat is no conflict. */
    isConflict: boolean;
  };

export type ResolvedInheritance<Field extends InheritableField> = {
  /** In the order the fields are used: bases by priority, a base's own fields before what it inherits. */
  inherited: InheritedField<Field>[];
  /** Copies that lose to a field of the same name. */
  shadowed: ShadowedField<Field>[];
};

const differs = (a: InheritableField, b: InheritableField): boolean =>
  a.type !== b.type || Boolean(a.isArray) !== Boolean(b.isArray);

type Effective<Field extends InheritableField> = {
  own: readonly Field[];
  resolved: ResolvedInheritance<Field>;
};

// One type's result from its own fields and its bases' finished results.
function combine<Field extends InheritableField>(
  dataTypeId: string,
  graph: InheritanceGraph<Field>,
  finished: Map<string, Effective<Field>>,
): Effective<Field> {
  const own = graph.readFields(dataTypeId);
  const ownNames = new Set(own.map((field) => field.name));
  const taken = new Map<string, InheritedField<Field>>();
  const inherited: InheritedField<Field>[] = [];
  const shadowed: ShadowedField<Field>[] = [];

  for (const base of graph.readBases(dataTypeId)) {
    const effective = finished.get(base);
    if (!effective) continue;
    const reachable: InheritedField<Field>[] = [
      ...effective.own.map((field) => ({ field, via: base, declaredIn: base })),
      ...effective.resolved.inherited.map((entry) => ({ ...entry, via: base })),
    ];

    for (const entry of reachable) {
      const name = entry.field.name;
      const isRepeat = shadowed.some(
        (other) =>
          other.field.name === name && other.declaredIn === entry.declaredIn,
      );
      if (isRepeat) continue;
      if (ownNames.has(name)) {
        const mine = own.find((field) => field.name === name)!;
        shadowed.push({
          ...entry,
          winner: { kind: "own" },
          isConflict: differs(mine, entry.field),
        });
        continue;
      }
      const earlier = taken.get(name);
      // The same declaration reached through two bases (a diamond) is one field, not two.
      if (earlier?.declaredIn === entry.declaredIn) continue;
      if (earlier) {
        shadowed.push({
          ...entry,
          winner: {
            kind: "inherited",
            via: earlier.via,
            declaredIn: earlier.declaredIn,
          },
          isConflict: differs(earlier.field, entry.field),
        });
        continue;
      }
      taken.set(name, entry);
      inherited.push(entry);
    }
  }

  return { own, resolved: { inherited, shadowed } };
}

/**
 * The fields a data type inherits, with the copies that lose to a field of the same name.
 * A cycle in the graph is cut where it closes, so a broken spec still resolves.
 */
export function resolveInheritedFields<Field extends InheritableField>(
  dataTypeId: string,
  graph: InheritanceGraph<Field>,
): ResolvedInheritance<Field> {
  const finished = new Map<string, Effective<Field>>();
  const onPath = new Set<string>();
  const stack: { id: string; expanded: boolean }[] = [
    { id: dataTypeId, expanded: false },
  ];

  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    if (finished.has(top.id)) {
      stack.pop();
      continue;
    }
    if (top.expanded) {
      stack.pop();
      onPath.delete(top.id);
      finished.set(top.id, combine(top.id, graph, finished));
      continue;
    }
    top.expanded = true;
    onPath.add(top.id);
    for (const base of graph.readBases(top.id)) {
      if (!finished.has(base) && !onPath.has(base))
        stack.push({ id: base, expanded: false });
    }
  }

  return finished.get(dataTypeId)!.resolved;
}

/** True when giving `dataTypeId` these bases would make it inherit from itself. */
export function detectInheritanceCycle(
  dataTypeId: string,
  bases: readonly string[],
  readBases: (dataTypeId: string) => readonly string[],
): boolean {
  const seen = new Set<string>();
  const stack = [...bases];

  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === dataTypeId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...readBases(id));
  }

  return false;
}
