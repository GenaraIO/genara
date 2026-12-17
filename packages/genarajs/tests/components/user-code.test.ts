import { describe, test, expect } from "bun:test";
import { userCode } from "@/components/user-code";
import { fullMatch } from "@tests/_helpers";

describe("userCode", () => {
  describe("positive", () => {
    test("renders the built-in default section comment", () => {
      expect(userCode()().toString()).toBe(
        "//User Defined Code Section, You can edit this",
      );
    });

    test("renders a custom default when provided", () => {
      expect(userCode("const answer = 42;")().toString()).toBe(
        "const answer = 42;",
      );
    });

    test("exposes a unique, namespaced group id", () => {
      expect(userCode()().id).toMatch(/^userCode_\d+$/);
    });

    test("regex captures multi-line user code", () => {
      expect(fullMatch(userCode()().regex, "line1\nline2\nline3")).toBe(true);
    });
  });

  describe("negative", () => {
    test("a custom default overrides (does not fall back to) the built-in text", () => {
      expect(userCode("custom")().toString()).not.toBe(
        "//User Defined Code Section, You can edit this",
      );
    });

    test("an empty custom default renders nothing", () => {
      expect(userCode("")().toString()).toBe("");
    });
  });
});
