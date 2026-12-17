import { describe, test, expect } from "bun:test";
import { camelCase } from "@/components/camel-case";
import { fullMatch } from "@tests/_helpers";

describe("camelCase", () => {
  describe("positive", () => {
    test("converts space-separated words to camelCase", () => {
      expect(camelCase("this girl is on fire")().toString()).toBe(
        "thisGirlIsOnFire",
      );
    });

    test("collapses kebab and snake separators", () => {
      expect(camelCase("foo-bar_baz")().toString()).toBe("fooBarBaz");
    });

    test("lowercases the first letter", () => {
      expect(camelCase("Hello World")().toString()).toBe("helloWorld");
    });

    // Regression for F-LIB-08: `.toLowerCase()` ran before the word split.
    // That removed the only boundary hint, the capital letter.
    // camelCase("helloWorld") gave "helloworld", camelCase("HTTPServer") gave "httpserver" (measured 2026-08-08).
    test("is idempotent: its own output round-trips unchanged", () => {
      expect(camelCase("helloWorld")().toString()).toBe("helloWorld");
    });

    test("splits an acronym followed by a word", () => {
      expect(camelCase("HTTPServer")().toString()).toBe("httpServer");
    });

    test("matches its own docstring example", () => {
      expect(camelCase("thisGirlIsOnFire")().toString()).toBe(
        "thisGirlIsOnFire",
      );
    });

    test("regex matches its own rendered output", () => {
      const result = camelCase("hello world")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });

    test("exposes a unique, namespaced group id", () => {
      expect(camelCase("a b")().id).toMatch(/^camelCase_\d+$/);
    });
  });

  describe("negative", () => {
    test("regex rejects PascalCase (leading uppercase)", () => {
      expect(fullMatch(camelCase("x")().regex, "HelloWorld")).toBe(false);
    });

    test("regex rejects hyphenated strings", () => {
      expect(fullMatch(camelCase("x")().regex, "hello-world")).toBe(false);
    });

    test("regex rejects a leading digit", () => {
      expect(fullMatch(camelCase("x")().regex, "1hello")).toBe(false);
    });
  });
});
