import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, readFile } from "fs/promises";
import os from "os";
import path from "path";
import { GenaraFile } from "@/file";
import type { ComponentResultBuilder } from "@/types/component-result-builder";

/** A minimal component builder with a known rendered string and regex source. */
const comp =
  (text: string, source: string): ComponentResultBuilder =>
  () => ({ toString: () => text, regex: new RegExp(source), id: text });

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-file-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("GenaraFile", () => {
  describe("positive", () => {
    test("describes itself as a file node", () => {
      const file = GenaraFile(comp("a.txt", "a"), [comp("x", "x")]);
      expect(file.type).toBe("file");
    });

    test("exposes the resolved name and the given components", () => {
      const components = [comp("x", "x")];
      const file = GenaraFile(comp("a.txt", "a"), components);
      expect(file.name.toString()).toBe("a.txt");
      expect(file.components).toBe(components);
    });

    test("writes concatenated component output and regex to disk", async () => {
      const file = GenaraFile(comp("out.txt", "out"), [
        comp("Hello", "Hel"),
        comp(" World", "Wor"),
      ]);
      await file.writeToDisk(tmp);

      const content = await readFile(path.join(tmp, "out.txt"), "utf8");
      const regex = await readFile(path.join(tmp, "out.txt.regex"), "utf8");
      expect(content).toBe("Hello World");
      expect(regex).toBe("HelWor");
    });

    test("produces an empty file when there are no components", async () => {
      const file = GenaraFile(comp("empty.txt", "e"), []);
      await file.writeToDisk(tmp);
      expect(await readFile(path.join(tmp, "empty.txt"), "utf8")).toBe("");
    });
  });

  describe("negative", () => {
    test("refuses a name that escapes the output directory", async () => {
      const file = GenaraFile(comp("../escaped.txt", "e"), [comp("a", "a")]);
      await expect(file.writeToDisk(tmp)).rejects.toThrow(
        "Refusing to write outside the output directory",
      );
      await expect(
        readFile(path.resolve(tmp, "../escaped.txt"), "utf8"),
      ).rejects.toThrow();
    });

    test("rejects when writing into a non-existent directory", async () => {
      const file = GenaraFile(comp("x.txt", "x"), [comp("a", "a")]);
      const missing = path.join(tmp, "does-not-exist");
      await expect(file.writeToDisk(missing)).rejects.toThrow();
    });
  });
});
