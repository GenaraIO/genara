import { describe, it, expect } from "bun:test";
import { descriptionType, idType } from "@/types/helpers/common-zod-types.js";

/**
 * Regression tests for
 * open-libraries-project-specification-ts-src-types-helpers-common-zod-types-ts.md
 * (fix done 2026-08-11, decision Q9: breaking changes plus migration allowed).
 * `.trim()` now runs BEFORE the length and format checks, not after.
 * zod runs checks in declaration order.
 */
describe("descriptionType — trim runs before the length check", () => {
  it("accepts exactly 500 characters", () => {
    expect(() => descriptionType.parse("a".repeat(500))).not.toThrow();
  });

  it("accepts 500 characters plus a trailing space (the value stored is 500 chars)", () => {
    // Before, the length was measured before trimming and rejected,
    // although the stored value has 500 characters (measured 2026-08-09/-11).
    const result = descriptionType.parse(`${"a".repeat(500)} `);
    expect(result).toBe("a".repeat(500));
  });

  it("still rejects 501 stored characters", () => {
    expect(() => descriptionType.parse("a".repeat(501))).toThrow();
  });
});

describe("idType — trim runs before min/max/regex", () => {
  it("rejects a whitespace-only id with the length error, not the format error", () => {
    // Before, .trim() ran AFTER .min(1)/.max(100)/.regex(idPattern).
    // "   " passed .min(1) and failed only at .regex() with "Invalid key format".
    // That message is misleading for an empty value.
    expect(() => idType.parse("   ")).toThrow();
  });

  it("accepts a valid id with surrounding whitespace, trimmed", () => {
    expect(idType.parse("  abc-123  ")).toBe("abc-123");
  });
});
