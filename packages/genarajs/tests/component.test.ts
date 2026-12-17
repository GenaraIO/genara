import { describe, test, expect } from "bun:test";
import { defineComponent } from "@/component";
import { genara } from "@/index";
import { fullMatch } from "@tests/_helpers";

describe("main component tests", () => {
  describe("positive", () => {
    test("defineComponent returns a callable factory", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      expect(typeof greeting).toBe("function");
    });

    test("invoking the factory yields a ComponentResult builder", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      const builder = greeting({ name: "world" });
      expect(typeof builder).toBe("function");

      const result = builder();
      expect(typeof result.toString()).toBe("string");
      expect(result.regex).toBeInstanceOf(RegExp);
      expect(typeof result.id).toBe("string");
    });

    test("interpolates props into the rendered output", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      expect(greeting({ name: "world" })().toString()).toBe("hello world");
    });

    test("renders deeply nested prop access paths", () => {
      const mycomponent = defineComponent(
        "mycomponent",
        (props: any) =>
          genara`mama ${props.mama}, miamamapapa ${props.mia[1].papa.pop}`,
      );

      const result = mycomponent({
        mama: "MAMA",
        mia: [null, { papa: { pop: "POP" } }],
      })();

      expect(result.toString()).toBe("mama MAMA, miamamapapa POP");
    });

    test("derives the capture-group id from the component name", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      expect(greeting({ name: "x" })().id).toMatch(/^greeting_\d+$/);
    });

    test("the generated regex matches the rendered output", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      const result = greeting({ name: "world" })();
      expect(fullMatch(result.regex, result.toString())).toBe(true);
    });

    test("collapses literal whitespace into a flexible matcher", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      // Rendered with a single space, but the regex treats whitespace as \s+.
      expect(
        fullMatch(greeting({ name: "world" })().regex, "hello   world"),
      ).toBe(true);
    });
  });

  describe("negative", () => {
    test("throws when a required nested prop path is missing", () => {
      const mycomponent = defineComponent(
        "mycomponent",
        (props: any) =>
          genara`mama ${props.mama}, miamamapapa ${props.mia[1].papa.pop}`,
      );
      // props.mia is undefined -> property access throws while building the template.
      expect(() => mycomponent({ mama: "MAMA" })).toThrow();
    });

    test("the generated regex rejects unrelated content", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      const result = greeting({ name: "world" })();
      expect(fullMatch(result.regex, "goodbye world")).toBe(false);
    });

    test("the generated regex rejects a partial prefix", () => {
      const greeting = defineComponent(
        "greeting",
        (props: any) => genara`hello ${props.name}`,
      );
      const result = greeting({ name: "world" })();
      expect(fullMatch(result.regex, "hello")).toBe(false);
    });
  });
});
