import { describe, test, expect } from "bun:test";
import { trackDependencies } from "@/reverse-engineering/track-dependencies";
import { createTrackedProps } from "@/reverse-engineering/tracked-props";

describe("trackDependencies", () => {
  test("records every path a nested access reaches, in order", () => {
    const accessed = trackDependencies((props: any) => props.foo.bar);

    expect(accessed.map((p) => p.toString())).toEqual(["foo", "foo.bar"]);
  });

  test("turns a numeric property into a number segment, for array-style access", () => {
    const accessed = trackDependencies((props: any) => props.services[0].name);

    expect(accessed.map((p) => p.path)).toEqual([
      ["services"],
      ["services", 0],
      ["services", 0, "name"],
    ]);
  });

  test("only records the branch func actually took", () => {
    const accessed = trackDependencies((props: any) => props.a.left);

    expect(accessed.map((p) => p.toString())).toEqual(["a", "a.left"]);
  });

  test("lets an exception from func reach the caller instead of swallowing it", () => {
    expect(() =>
      trackDependencies((props: any) => {
        void props.a;
        throw new Error("boom");
      }),
    ).toThrow("boom");
  });
});

describe("createTrackedProps", () => {
  test("returns the same tracked child on a second access, not undefined", () => {
    const p = createTrackedProps();
    const first = p.foo;
    const second = p.foo;

    expect(first).toBe(second);
  });

  test("does not record a path twice for a repeated access", () => {
    const accessed: import("@/reverse-engineering/access-path").AccessPath[] = [];
    const p = createTrackedProps([], accessed);
    void p.foo;
    void p.foo;

    expect(accessed.map((a) => a.toString())).toEqual(["foo"]);
  });

  test("stringifies without throwing, at the root and at a nested path", () => {
    const root = createTrackedProps();
    expect(String(root)).toBe("proxy_");

    const child = root.a.b;
    expect(String(child)).toBe("proxy_a_b");
  });
});
