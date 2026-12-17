import { describe, test, expect } from "bun:test";
import { AccessPath } from "@/reverse-engineering/access-path";

describe("AccessPath", () => {
  test("toString joins the path with dots, numeric segments included", () => {
    expect(new AccessPath(["services", 0, "name"]).toString()).toBe(
      "services.0.name",
    );
  });

  test("apply walks the path down to the leaf value", () => {
    const path = new AccessPath(["a", "b"]);

    expect(path.apply({ a: { b: 42 } })).toBe(42);
  });

  test("apply returns the remaining object when the path ends on one", () => {
    const path = new AccessPath(["a"]);

    expect(path.apply({ a: { b: 1 } })).toEqual({ b: 1 });
  });

  test("apply returns a null leaf as null, not {} (F-LIB-05)", () => {
    const path = new AccessPath(["a", "b"]);

    expect(path.apply({ a: { b: null } })).toBeNull();
  });
});
