import { describe, test, expect, spyOn } from "bun:test";
import { GenaraContext } from "@/reverse-engineering/genara-context";
import { GenaraContextEntryType } from "@/types/context-type";

describe("GenaraContext", () => {
  describe("positive", () => {
    test("pushes component begin onto both stacks and tracks the current component", () => {
      const ctx = new GenaraContext();
      ctx.componentBegin("a");
      expect(ctx.currentComponent()).toEqual({
        type: GenaraContextEntryType.COMPONENT_BEGIN,
        id: "a",
      });
      expect(ctx.globalStack).toHaveLength(1);
    });

    test("componentEnd pops the component stack but records on the global stack", () => {
      const ctx = new GenaraContext();
      ctx.componentBegin("a");
      ctx.componentEnd("a");
      expect(ctx.currentComponent()).toBeUndefined();
      expect(ctx.globalStack).toHaveLength(2);
      expect(ctx.globalStack[1]).toEqual({
        type: GenaraContextEntryType.COMPONENT_END,
        id: "a",
      });
    });

    test("propsModification records a transformed-prop entry on the global stack", () => {
      const ctx = new GenaraContext();
      ctx.propsModification("prop");
      expect(ctx.globalStack).toEqual([
        { type: GenaraContextEntryType.PROP_TRANSFORMED, id: "prop" },
      ]);
    });

    test("contextReset clears both stacks", () => {
      const ctx = new GenaraContext();
      ctx.componentBegin("a");
      ctx.contextReset();
      expect(ctx.globalStack).toEqual([]);
      expect(ctx.componentStack).toEqual([]);
    });

    test("visualizeStack logs the current stack", () => {
      const ctx = new GenaraContext();
      ctx.componentBegin("a");
      const log = spyOn(console, "log").mockImplementation(() => {});
      ctx.visualizeStack();
      expect(log).toHaveBeenCalled();
      log.mockRestore();
    });
  });

  describe("negative", () => {
    test("currentComponent returns undefined on an empty stack", () => {
      const ctx = new GenaraContext();
      expect(ctx.currentComponent()).toBeUndefined();
    });

    test("componentEnd on an empty stack does not throw and still records an END entry", () => {
      const ctx = new GenaraContext();
      expect(() => ctx.componentEnd("ghost")).not.toThrow();
      expect(ctx.componentStack).toEqual([]);
      expect(ctx.globalStack).toEqual([
        { type: GenaraContextEntryType.COMPONENT_END, id: "ghost" },
      ]);
    });
  });
});
