import { describe, test, expect } from "bun:test";
import { toEnvComment } from "@/components/env-comment";

describe("toEnvComment", () => {
  describe("positive", () => {
    test("prefixes a single line with '# '", () => {
      expect(toEnvComment("hello")).toBe("# hello");
    });

    test("prefixes every line independently", () => {
      expect(toEnvComment("a\nb")).toBe("# a\n# b");
    });

    test("preserves tabs (a valid whitespace character)", () => {
      expect(toEnvComment("a\tb")).toBe("# a\tb");
    });
  });

  describe("negative", () => {
    test("strips control characters such as NUL", () => {
      expect(toEnvComment("a\x00b")).toBe("# ab");
    });

    test("normalizes CRLF to LF (no stray carriage returns)", () => {
      const result = toEnvComment("a\r\nb");
      expect(result).toBe("# a\n# b");
      expect(result).not.toContain("\r");
    });

    test("strips DEL (0x7F)", () => {
      expect(toEnvComment("a\x7Fb")).toBe("# ab");
    });
  });
});
