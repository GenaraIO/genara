import { describe, test, expect } from "bun:test";
import { assertIsRenderedFolder } from "@/engine/assert-is-rendered-folder";

const validTree = {
  type: "folder",
  name: { toString: () => "x" },
  children: [],
  writeToDisk: async () => {},
};

describe("assertIsRenderedFolder", () => {
  describe("positive", () => {
    test("accepts a well-formed folder tree", () => {
      expect(() => assertIsRenderedFolder(validTree)).not.toThrow();
    });
  });

  describe("negative", () => {
    const invalid: [string, unknown][] = [
      ["null", null],
      ["empty object", {}],
      ["wrong type", { ...validTree, type: "file" }],
      ["missing children", { ...validTree, children: undefined }],
      ["non-array children", { ...validTree, children: {} }],
      ["missing writeToDisk", { ...validTree, writeToDisk: undefined }],
      ["missing name", { ...validTree, name: undefined }],
    ];

    test.each(invalid)("rejects %s", (_label, value) => {
      expect(() => assertIsRenderedFolder(value)).toThrow(
        "did not return a folder tree",
      );
    });
  });
});
