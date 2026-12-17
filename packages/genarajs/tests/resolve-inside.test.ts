import { describe, test, expect } from "bun:test";
import path from "path";
import { resolveInside } from "@/resolve-inside";

const root = path.resolve(path.sep === "\\" ? "C:\\out" : "/out");

describe("resolveInside", () => {
  describe("positive", () => {
    test("resolves a plain name against the root", () => {
      expect(resolveInside(root, "a.txt")).toBe(path.join(root, "a.txt"));
    });

    test("resolves a nested name", () => {
      expect(resolveInside(root, "src/deep/a.txt")).toBe(
        path.join(root, "src", "deep", "a.txt"),
      );
    });

    test("allows a `..` that stays inside", () => {
      expect(resolveInside(root, "src/../a.txt")).toBe(
        path.join(root, "a.txt"),
      );
    });

    test("allows the root itself", () => {
      expect(resolveInside(root, ".")).toBe(root);
    });

    test("normalises an unresolved root before comparing", () => {
      expect(resolveInside(path.join(root, "sub", ".."), "a.txt")).toBe(
        path.join(root, "a.txt"),
      );
    });
  });

  describe("negative", () => {
    test("rejects a name that climbs out", () => {
      expect(() => resolveInside(root, "../pwned.txt")).toThrow(
        "Refusing to write outside the output directory",
      );
    });

    test("rejects a name that climbs out through a subfolder", () => {
      expect(() => resolveInside(root, "src/../../pwned.txt")).toThrow(
        "Refusing to write outside the output directory",
      );
    });

    test("rejects an absolute name", () => {
      const absolute = path.resolve(root, "..", "elsewhere", "a.txt");
      expect(() => resolveInside(root, absolute)).toThrow(
        "Refusing to write outside the output directory",
      );
    });

    // "C:\\outsider" starts with the same characters as "C:\\out" but is a sibling.
    test("rejects a sibling directory sharing the root's prefix", () => {
      expect(() => resolveInside(root, "../outsider/a.txt")).toThrow(
        "Refusing to write outside the output directory",
      );
    });
  });
});
