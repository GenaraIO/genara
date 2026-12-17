import { describe, test, expect } from "bun:test";
import { httpHeaderCase } from "@/components/http-header-case";
import { fullMatch } from "@tests/_helpers";

describe("httpHeaderCase", () => {
  describe("positive", () => {
    test("converts space-separated words to Train-Case", () => {
      expect(httpHeaderCase("content type")().toString()).toBe("Content-Type");
    });

    test("splits camelCase into capitalized, hyphenated words", () => {
      expect(httpHeaderCase("contentType")().toString()).toBe("Content-Type");
    });

    test("strips diacritics and capitalizes each word", () => {
      expect(httpHeaderCase("x custom héader")().toString()).toBe(
        "X-Custom-Header",
      );
    });

    test("regex matches its own rendered output", () => {
      const result = httpHeaderCase("content type")();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });

    // Documents F-LIB-08: `_` is a tchar (RFC 7230 3.2.6), so it is not a separator here.
    // This differs from kebabCase/snakeCase. Both inputs are already valid header tokens and stay unchanged.
    test("leaves an already-valid token with underscores untouched (tchar, not a separator)", () => {
      expect(httpHeaderCase("DATABASE_URL")().toString()).toBe("DATABASE_URL");
    });

    test("leaves an already all-uppercase acronym token untouched", () => {
      expect(httpHeaderCase("HTTPServer")().toString()).toBe("HTTPServer");
    });
  });

  describe("negative", () => {
    test("regex rejects whitespace inside the header name", () => {
      expect(fullMatch(httpHeaderCase("x")().regex, "Content Type")).toBe(
        false,
      );
    });

    test("regex rejects an empty string", () => {
      expect(fullMatch(httpHeaderCase("x")().regex, "")).toBe(false);
    });
  });
});
