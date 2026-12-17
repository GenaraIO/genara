import { describe, test, expect } from "bun:test";
import { kebabCase } from "@/components/kebab-case";
import { fullMatch } from "@tests/_helpers";

describe("kebabCase", () => {
  describe("positive", () => {
    test("converts space-separated words to kebab-case", () => {
      expect(kebabCase("Hello World")().toString()).toBe("hello-world");
    });

    test("splits camelCase into hyphenated words", () => {
      expect(kebabCase("helloWorld")().toString()).toBe("hello-world");
    });

    // Regression for F-LIB-08: the acronym rule (step 3) was missing.
    // kebabCase("HTTPServer") gave "httpserver" instead of "http-server" (measured 2026-08-09).
    test("splits an acronym followed by a word", () => {
      expect(kebabCase("HTTPServer")().toString()).toBe("http-server");
    });

    test("strips diacritics", () => {
      expect(kebabCase("Café Crème")().toString()).toBe("cafe-creme");
    });

    test("collapses repeated separators and trims edges", () => {
      expect(kebabCase("__foo  bar__")().toString()).toBe("foo-bar");
    });

    test("regex matches its own rendered output", () => {
      const result = kebabCase("Hello World")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex rejects uppercase characters", () => {
      expect(fullMatch(kebabCase("x")().regex, "Hello-World")).toBe(false);
    });

    test("regex rejects underscores", () => {
      expect(fullMatch(kebabCase("x")().regex, "hello_world")).toBe(false);
    });

    test("regex rejects a leading hyphen", () => {
      expect(fullMatch(kebabCase("x")().regex, "-hello")).toBe(false);
    });
  });
});
