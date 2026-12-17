import { describe, test, expect } from "bun:test";
import { genaraFor } from "@/components/for";
import { camelCase } from "@/components/camel-case";
import { genaraTag as genara } from "@/genara-tag";

describe("genaraFor", () => {
  describe("positive", () => {
    test("renders each item through the template", () => {
      const result = genaraFor(["foo bar", "baz qux"], (item: string) =>
        camelCase(item),
      )();
      expect(result.toString()).toBe("fooBarbazQux");
    });

    test("inserts the separator between items", () => {
      const result = genaraFor(
        ["foo bar", "baz qux"],
        (item: string) => camelCase(item),
        " | ",
      )();
      expect(result.toString()).toBe("fooBar | bazQux");
    });

    test("exposes a unique, namespaced group id and a RegExp", () => {
      const result = genaraFor(["a b"], (item: string) => camelCase(item))();
      expect(result.id).toMatch(/^forloop_\d+$/);
      expect(result.regex).toBeInstanceOf(RegExp);
    });
  });

  describe("negative", () => {
    test("renders nothing for an empty list", () => {
      const result = genaraFor(
        [],
        (item: string) => camelCase(item),
        " | ",
      )();
      expect(result.toString()).toBe("");
    });

    test("does not append a trailing separator after a single item", () => {
      const result = genaraFor(
        ["foo bar"],
        (item: string) => camelCase(item),
        " | ",
      )();
      expect(result.toString()).toBe("fooBar");
    });

    test("builds a valid RegExp with a whitespace separator inside a genara tag", () => {
      // Regression: a whitespace separator used to produce `\s+{0,1}` after the
      // outer format pass, throwing "nothing to repeat". It must now render and
      // compile cleanly.
      const block = genara`class X {
  ${genaraFor(
    ["a: number;", "b: string;"],
    (s: string) => genara`${s}`,
    "\n  ",
  )}
}`;
      expect(() => block()).not.toThrow();
      const rendered = block();
      expect(rendered.regex).toBeInstanceOf(RegExp);
      // The separator group survives the format pass as an optional `(?:\s+)?`.
      expect(rendered.regex.source).toContain("(?:\\s+)?");
      // Comma/non-whitespace separators stay valid too.
      const commaFor = genaraFor(
        ["a", "b"],
        (s: string) => genara`${s}`,
        ",",
      )();
      expect(() => new RegExp(commaFor.regex.source)).not.toThrow();
      expect(commaFor.regex.source).toContain("(?:,)?");
    });
  });
});
