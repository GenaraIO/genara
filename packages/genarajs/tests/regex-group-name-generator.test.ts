import { describe, test, expect } from "bun:test";
import { getUniqueGroupeName } from "@/regex-group-name-generator";

describe("getUniqueGroupeName", () => {
  describe("positive", () => {
    test("suffixes the base name with an incrementing counter", () => {
      const base = `grp-${Date.now()}`;
      // First call initialises the counter (the `if (!counters[name])` branch),
      // subsequent calls take the already-initialised branch.
      expect(getUniqueGroupeName(base)).toBe(`${base}_0`);
      expect(getUniqueGroupeName(base)).toBe(`${base}_1`);
      expect(getUniqueGroupeName(base)).toBe(`${base}_2`);
    });

    test("tracks counters per base name independently", () => {
      const a = `a-${Date.now()}`;
      const b = `b-${Date.now()}`;
      expect(getUniqueGroupeName(a)).toBe(`${a}_0`);
      expect(getUniqueGroupeName(b)).toBe(`${b}_0`);
      expect(getUniqueGroupeName(a)).toBe(`${a}_1`);
    });
  });

  describe("negative", () => {
    test("still produces a counter suffix for an empty base name", () => {
      const first = getUniqueGroupeName("");
      const second = getUniqueGroupeName("");
      expect(first).toMatch(/^_\d+$/);
      // The same (empty) base name keeps incrementing rather than colliding.
      expect(second).not.toBe(first);
    });
  });
});
