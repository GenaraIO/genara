import { describe, test, expect } from "bun:test";
import { screamingSnakeCase } from "@/components/screaming-snake-case";
import { fullMatch } from "@tests/_helpers";

describe("screamingSnakeCase", () => {
  describe("positive", () => {
    test("converts space-separated words to SCREAMING_SNAKE_CASE", () => {
      expect(screamingSnakeCase("hello world")().toString()).toBe(
        "HELLO_WORLD",
      );
    });

    test("splits camelCase into underscored, uppercased words", () => {
      expect(screamingSnakeCase("helloWorld")().toString()).toBe("HELLO_WORLD");
    });

    // Regression for F-LIB-01: `.split(/ |\B(?=[A-Z])/)` split before every capital letter after the first.
    // So it broke an already correct input into single letters.
    // The two old tests fed only `hello world` and `helloWorld`, so they never saw it.
    test("leaves an already SCREAMING_SNAKE_CASE input untouched", () => {
      expect(screamingSnakeCase("DATABASE_URL")().toString()).toBe(
        "DATABASE_URL",
      );
    });

    test("is idempotent on its own output", () => {
      const once = screamingSnakeCase("some value")().toString();
      expect(screamingSnakeCase(once)().toString()).toBe(once);
    });

    test("splits an acronym followed by a word", () => {
      expect(screamingSnakeCase("HTTPServer")().toString()).toBe(
        "HTTP_SERVER",
      );
    });

    test("normalizes diacritics and trims separators", () => {
      expect(screamingSnakeCase("--café. au lait--")().toString()).toBe(
        "CAFE_AU_LAIT",
      );
    });

    test("regex matches its own rendered output", () => {
      const result = screamingSnakeCase("hello world")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex rejects lowercase characters", () => {
      expect(fullMatch(screamingSnakeCase("x")().regex, "hello_world")).toBe(
        false,
      );
    });

    test("regex rejects hyphens", () => {
      expect(fullMatch(screamingSnakeCase("x")().regex, "HELLO-WORLD")).toBe(
        false,
      );
    });

    test("regex rejects a leading underscore", () => {
      expect(fullMatch(screamingSnakeCase("x")().regex, "_HELLO")).toBe(false);
    });
  });
});
