import { describe, test, expect } from "bun:test";
import { pascalCase } from "@/components/pascal-case";
import { fullMatch } from "@tests/_helpers";

describe("pascalCase", () => {
  describe("positive", () => {
    test("converts space-separated words to PascalCase", () => {
      expect(pascalCase("hello world")().toString()).toBe("HelloWorld");
    });

    test("normalizes mixed separators", () => {
      expect(pascalCase("foo-bar baz")().toString()).toBe("FooBarBaz");
    });

    test("uppercases the first letter", () => {
      expect(pascalCase("hello")().toString()).toBe("Hello");
    });

    // Regression for F-LIB-08: the old chain split only at non-alphanumeric characters.
    // It never saw a camelCase boundary.
    // pascalCase("helloWorld") gave "Helloworld", pascalCase("HTTPServer") gave "Httpserver" (measured 2026-08-08).
    test("splits camelCase into PascalCase words", () => {
      expect(pascalCase("helloWorld")().toString()).toBe("HelloWorld");
    });

    test("splits an acronym followed by a word", () => {
      expect(pascalCase("HTTPServer")().toString()).toBe("HttpServer");
    });

    test("exposes a group id without the historic typo", () => {
      expect(pascalCase("a b")().id).toMatch(/^pascalCase_\d+$/);
    });

    test("regex matches its own rendered output", () => {
      const result = pascalCase("hello world")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex rejects a lowercase first letter", () => {
      expect(fullMatch(pascalCase("x")().regex, "helloWorld")).toBe(false);
    });

    test("regex rejects hyphenated strings", () => {
      expect(fullMatch(pascalCase("x")().regex, "Hello-World")).toBe(false);
    });

    test("regex rejects a leading digit", () => {
      expect(fullMatch(pascalCase("x")().regex, "1Hello")).toBe(false);
    });
  });
});
