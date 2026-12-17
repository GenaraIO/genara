import { describe, test, expect, beforeEach } from "bun:test";
import { genaraTag, genaraToString, genaraToRegex } from "@/genara-tag";
import { genaraContext } from "@/reverse-engineering/genara-context";
import type { ComponentResultBuilder } from "@/types/component-result-builder";

/** A minimal component builder for exercising interpolation. */
const builder =
  (text: string, source: string): ComponentResultBuilder =>
  () => ({ toString: () => text, regex: new RegExp(source), id: text });

const fullMatch = (regex: RegExp, value: string): boolean =>
  new RegExp(`^(?:${regex.source})$`).test(value);

describe("genara-tag", () => {
  // Reset the shared context so id generation is deterministic regardless of
  // what other test files left on the global stack.
  beforeEach(() => genaraContext.contextReset());

  describe("genaraToString", () => {
    describe("positive", () => {
      test("stringifies plain values", () => {
        expect(genaraToString("hello")).toBe("hello");
        expect(genaraToString(42)).toBe("42");
      });

      test("invokes a builder and stringifies its result", () => {
        expect(genaraToString(builder("INNER", "INNER"))).toBe("INNER");
      });
    });

    describe("negative", () => {
      test("does not call non-function values (uses their toString)", () => {
        expect(genaraToString({})).toBe("[object Object]");
      });
    });
  });

  describe("genaraToRegex", () => {
    describe("positive", () => {
      test("escapes plain values", () => {
        expect(genaraToRegex("a.b")).toBe("a\\.b");
        expect(genaraToRegex(42)).toBe("42");
      });

      test("uses a builder's regex source when present", () => {
        expect(genaraToRegex(builder("x", "foo\\d+"))).toBe("foo\\d+");
      });
    });

    describe("negative", () => {
      test("falls back to escaping toString when a function exposes no regex", () => {
        const fn = () => "a.b";
        expect(genaraToRegex(fn)).toBe("a\\.b");
      });
    });
  });

  describe("genaraTag", () => {
    describe("positive", () => {
      test("renders interpolated values into the output", () => {
        const result = genaraTag`hello ${"world"}`();
        expect(result.toString()).toBe("hello world");
      });

      test("produces a RegExp that matches its own rendered output", () => {
        const result = genaraTag`hello ${"world"}`();
        expect(fullMatch(result.regex, "hello world")).toBe(true);
      });

      test("escapes literal regex characters from the static template", () => {
        const result = genaraTag`a.b ${"c"}`();
        expect(result.regex.test("a.b c")).toBe(true);
      });

      test("treats template whitespace as flexible (\\s+)", () => {
        const result = genaraTag`hello ${"world"}`();
        expect(result.regex.test("hello     world")).toBe(true);
      });

      test("falls back to an 'unknownComponent' id outside any component", () => {
        const result = genaraTag`x ${"y"}`();
        expect(result.id).toMatch(/^unknownComponent_\d+$/);
      });

      test("inlines a nested builder's regex source", () => {
        const result = genaraTag`x ${builder("INNER", "INNER")}`();
        expect(result.toString()).toBe("x INNER");
        expect(result.regex.source).toContain("INNER");
      });
    });

    describe("negative", () => {
      test("the regex rejects content differing at an escaped metacharacter", () => {
        const result = genaraTag`a.b ${"c"}`();
        // '.' was escaped, so 'aXb c' must not match.
        expect(fullMatch(result.regex, "aXb c")).toBe(false);
      });

      test("the regex rejects unrelated output", () => {
        const result = genaraTag`hello ${"world"}`();
        expect(fullMatch(result.regex, "goodbye world")).toBe(false);
      });
    });
  });
});
