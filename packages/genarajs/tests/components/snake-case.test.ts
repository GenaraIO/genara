import { describe, test, expect } from "bun:test";
import { snakeCase } from "@/components/snake-case";
import { fullMatch } from "@tests/_helpers";

describe("snakeCase", () => {
  describe("positive", () => {
    test("converts space-separated words to snake_case", () => {
      expect(snakeCase("Hello World")().toString()).toBe("hello_world");
    });

    test("splits camelCase into underscored words", () => {
      expect(snakeCase("helloWorld")().toString()).toBe("hello_world");
    });

    // Regression for F-LIB-01, same cause as in screamingSnakeCase:
    // `.split(/ |\B(?=[A-Z])/)` broke uppercase input into single letters (`DATABASE_URL` -> `d_a_t_a_b_a_s_e__u_r_l`).
    test("folds an uppercase input to whole words", () => {
      expect(snakeCase("DATABASE_URL")().toString()).toBe("database_url");
    });

    test("is idempotent on its own output", () => {
      const once = snakeCase("Some Value")().toString();
      expect(snakeCase(once)().toString()).toBe(once);
    });

    test("splits an acronym followed by a word", () => {
      expect(snakeCase("HTTPServer")().toString()).toBe("http_server");
    });

    test("normalizes diacritics and trims separators", () => {
      expect(snakeCase("--café. au lait--")().toString()).toBe("cafe_au_lait");
    });

    test("regex matches its own rendered output", () => {
      const result = snakeCase("Hello World")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex rejects uppercase characters", () => {
      expect(fullMatch(snakeCase("x")().regex, "Hello_World")).toBe(false);
    });

    test("regex rejects hyphens", () => {
      expect(fullMatch(snakeCase("x")().regex, "hello-world")).toBe(false);
    });

    test("regex rejects a leading underscore", () => {
      expect(fullMatch(snakeCase("x")().regex, "_hello")).toBe(false);
    });
  });
});
