import { describe, test, expect } from "bun:test";
import { userFormat } from "@/components/user-format";
import { fullMatch } from "@tests/_helpers";

describe("userFormat", () => {
  describe("positive", () => {
    test("renders nothing (whitespace is user-supplied)", () => {
      expect(userFormat().toString()).toBe("");
    });

    test("exposes a unique, namespaced group id", () => {
      expect(userFormat().id).toMatch(/^userFormat_\d+$/);
    });

    test("regex matches mixed whitespace", () => {
      expect(fullMatch(userFormat().regex, "  \t\n  ")).toBe(true);
    });

    test("regex matches an empty string", () => {
      expect(fullMatch(userFormat().regex, "")).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex rejects non-whitespace content", () => {
      expect(fullMatch(userFormat().regex, "abc")).toBe(false);
    });

    test("regex rejects whitespace surrounding visible characters", () => {
      expect(fullMatch(userFormat().regex, "  x  ")).toBe(false);
    });
  });
});
