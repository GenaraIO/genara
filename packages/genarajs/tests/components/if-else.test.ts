import { describe, test, expect } from "bun:test";
import { genaraIfElse } from "@/components/if-else";
import { camelCase } from "@/components/camel-case";

describe("genaraIfElse", () => {
  describe("positive", () => {
    test("renders the true branch when the condition holds", () => {
      const result = genaraIfElse(
        true,
        camelCase("yes value"),
        camelCase("no value"),
      )();
      expect(result.toString()).toBe("yesValue");
    });

    test("renders the false branch when the condition fails", () => {
      const result = genaraIfElse(
        false,
        camelCase("yes value"),
        camelCase("no value"),
      )();
      expect(result.toString()).toBe("noValue");
    });

    test("exposes a unique, namespaced group id and a RegExp", () => {
      const result = genaraIfElse(true, camelCase("a b"), camelCase("c d"))();
      expect(result.id).toMatch(/^ifcondition_\d+$/);
      expect(result.regex).toBeInstanceOf(RegExp);
    });
  });

  describe("negative", () => {
    test("does not render the false branch when the condition holds", () => {
      const result = genaraIfElse(
        true,
        camelCase("yes value"),
        camelCase("no value"),
      )();
      expect(result.toString()).not.toBe("noValue");
    });

    test("does not render the true branch when the condition fails", () => {
      const result = genaraIfElse(
        false,
        camelCase("yes value"),
        camelCase("no value"),
      )();
      expect(result.toString()).not.toBe("yesValue");
    });
  });
});
