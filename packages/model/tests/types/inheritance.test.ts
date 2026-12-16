import { describe, expect, it } from "bun:test";
import {
  detectInheritanceCycle,
  resolveInheritedFields,
  type InheritableField,
} from "../../src/types/inheritance";

type Graph = Record<string, { fields: InheritableField[]; bases: string[] }>;

const buildGraph = (graph: Graph) => ({
  readFields: (id: string) => graph[id]?.fields ?? [],
  readBases: (id: string) => graph[id]?.bases ?? [],
});

const field = (
  name: string,
  type = "STRING",
  isArray = false,
): InheritableField => ({ name, type, isArray });

describe("resolveInheritedFields", () => {
  it("returns nothing for a type without bases", () => {
    const result = resolveInheritedFields(
      "user",
      buildGraph({ user: { fields: [field("email")], bases: [] } }),
    );
    expect(result).toEqual({ inherited: [], shadowed: [] });
  });

  it("takes the bases in priority order, a base's own fields before what it inherits", () => {
    const graph = buildGraph({
      user: { fields: [field("email")], bases: ["auditable", "entity"] },
      auditable: { fields: [field("updatedBy")], bases: ["stamped"] },
      stamped: { fields: [field("updatedAt", "DATETIME")], bases: [] },
      entity: { fields: [field("id", "UUID")], bases: [] },
    });

    const result = resolveInheritedFields("user", graph);

    expect(
      result.inherited.map((entry) => [
        entry.field.name,
        entry.via,
        entry.declaredIn,
      ]),
    ).toEqual([
      ["updatedBy", "auditable", "auditable"],
      ["updatedAt", "auditable", "stamped"],
      ["id", "entity", "entity"],
    ]);
    expect(result.shadowed).toEqual([]);
  });

  it("lets the higher base win a shared name and flags a different type as a conflict", () => {
    const graph = buildGraph({
      user: { fields: [], bases: ["auditable", "tenant"] },
      auditable: { fields: [field("updatedAt", "DATETIME")], bases: [] },
      tenant: {
        fields: [field("updatedAt", "STRING"), field("region")],
        bases: [],
      },
    });

    const result = resolveInheritedFields("user", graph);

    expect(result.inherited.map((entry) => entry.field.name)).toEqual([
      "updatedAt",
      "region",
    ]);
    expect(result.shadowed).toEqual([
      {
        field: field("updatedAt", "STRING"),
        via: "tenant",
        declaredIn: "tenant",
        winner: {
          kind: "inherited",
          via: "auditable",
          declaredIn: "auditable",
        },
        isConflict: true,
      },
    ]);
  });

  it("treats the same definition in two bases as a repeat, not a conflict", () => {
    const graph = buildGraph({
      user: { fields: [], bases: ["a", "b"] },
      a: { fields: [field("id", "UUID")], bases: [] },
      b: { fields: [field("id", "UUID", false)], bases: [] },
    });

    expect(resolveInheritedFields("user", graph).shadowed[0]?.isConflict).toBe(
      false,
    );
  });

  it("keeps the type's own field and records the inherited copy it overrides", () => {
    const graph = buildGraph({
      user: { fields: [field("id", "STRING")], bases: ["entity"] },
      entity: {
        fields: [field("id", "UUID"), field("createdAt", "DATETIME")],
        bases: [],
      },
    });

    const result = resolveInheritedFields("user", graph);

    expect(result.inherited.map((entry) => entry.field.name)).toEqual([
      "createdAt",
    ]);
    expect(result.shadowed).toEqual([
      {
        field: field("id", "UUID"),
        via: "entity",
        declaredIn: "entity",
        winner: { kind: "own" },
        isConflict: true,
      },
    ]);
  });

  it("counts a field reached through two bases once (a diamond)", () => {
    const graph = buildGraph({
      user: { fields: [field("id", "STRING")], bases: ["a", "b"] },
      a: { fields: [], bases: ["root"] },
      b: { fields: [], bases: ["root"] },
      root: {
        fields: [field("id", "UUID"), field("createdAt", "DATETIME")],
        bases: [],
      },
    });

    const result = resolveInheritedFields("user", graph);

    expect(
      result.inherited.map((entry) => [entry.field.name, entry.via]),
    ).toEqual([["createdAt", "a"]]);
    expect(result.shadowed).toHaveLength(1);
  });

  it("cuts a cycle where it closes instead of looping", () => {
    const graph = buildGraph({
      a: { fields: [field("one")], bases: ["b"] },
      b: { fields: [field("two")], bases: ["a"] },
    });

    expect(
      resolveInheritedFields("a", graph).inherited.map(
        (entry) => entry.field.name,
      ),
    ).toEqual(["two"]);
  });

  it("skips a base that is still on the path and one that is unknown", () => {
    const graph = buildGraph({
      a: { fields: [], bases: ["b", "c"] },
      b: { fields: [field("x")], bases: ["c"] },
      c: { fields: [field("y")], bases: ["a"] },
    });

    expect(
      resolveInheritedFields("a", graph).inherited.map(
        (entry) => entry.field.name,
      ),
    ).toEqual(["x", "y"]);
  });
});

describe("detectInheritanceCycle", () => {
  const bases: Record<string, string[]> = {
    entity: [],
    auditable: ["entity"],
    user: ["auditable"],
  };
  const readBases = (id: string) => bases[id] ?? [];

  it("finds a type that would inherit from itself", () => {
    expect(detectInheritanceCycle("entity", ["user"], readBases)).toBe(true);
    expect(detectInheritanceCycle("user", ["user"], readBases)).toBe(true);
  });

  it("accepts bases that do not lead back", () => {
    expect(
      detectInheritanceCycle("user", ["auditable", "entity"], readBases),
    ).toBe(false);
  });
});
