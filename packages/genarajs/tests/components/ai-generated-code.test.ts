import { describe, test, expect } from "bun:test";
import { aiGeneratedCode } from "@/components/ai-generated-code";
import { fullMatch } from "@tests/_helpers";

describe("aiGeneratedCode", () => {
  describe("positive", () => {
    test("renders the AI-generated placeholder comment", () => {
      expect(aiGeneratedCode().toString()).toBe(
        "// AI-generated code goes here",
      );
    });

    test("exposes a unique, namespaced group id", () => {
      expect(aiGeneratedCode().id).toMatch(/^aiGeneratedCode_\d+$/);
    });

    test("regex matches arbitrary single-line content", () => {
      expect(fullMatch(aiGeneratedCode().regex, "const x = 42;")).toBe(true);
    });

    test("regex matches an empty body", () => {
      expect(fullMatch(aiGeneratedCode().regex, "")).toBe(true);
    });
  });

  describe("negative", () => {
    test("regex does not span newlines (single-line capture only)", () => {
      expect(fullMatch(aiGeneratedCode().regex, "line1\nline2")).toBe(false);
    });
  });
});
