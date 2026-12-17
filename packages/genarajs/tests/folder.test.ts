import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, readFile, stat } from "fs/promises";
import os from "os";
import path from "path";
import { GenaraFolder } from "@/folder";
import { GenaraFile } from "@/file";
import type { ComponentResultBuilder } from "@/types/component-result-builder";
import type { WriteableChild } from "@/types/writeable-child";

const comp =
  (text: string, source: string): ComponentResultBuilder =>
  () => ({ toString: () => text, regex: new RegExp(source), id: text });

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-folder-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("GenaraFolder", () => {
  describe("positive", () => {
    test("describes itself as a folder node", () => {
      const folder = GenaraFolder(comp("dir", "d"), []);
      expect(folder.type).toBe("folder");
    });

    test("exposes the resolved name and the given children", () => {
      const children: WriteableChild[] = [];
      const folder = GenaraFolder(comp("dir", "d"), children);
      expect(folder.name.toString()).toBe("dir");
      expect(folder.children).toBe(children);
    });

    test("creates the directory and forwards it to each child", async () => {
      const received: string[] = [];
      const child: WriteableChild = {
        type: "file",
        name: comp("c", "c")(),
        writeToDisk: async (dir) => {
          received.push(dir);
        },
      };
      const folder = GenaraFolder(comp("myfolder", "m"), [child]);
      await folder.writeToDisk(tmp);

      const dirPath = path.join(tmp, "myfolder");
      expect((await stat(dirPath)).isDirectory()).toBe(true);
      expect(received).toEqual([dirPath]);
    });

    test("writes nested file children into the created folder", async () => {
      const file = GenaraFile(comp("nested.txt", "n"), [comp("body", "b")]);
      const folder = GenaraFolder(comp("parent", "p"), [file]);
      await folder.writeToDisk(tmp);

      const content = await readFile(
        path.join(tmp, "parent", "nested.txt"),
        "utf8",
      );
      expect(content).toBe("body");
    });
  });

  describe("negative", () => {
    test("refuses a name that escapes the output directory", async () => {
      const folder = GenaraFolder(comp("../escaped-dir", "e"), []);
      await expect(folder.writeToDisk(tmp)).rejects.toThrow(
        "Refusing to write outside the output directory",
      );
    });

    // A well-named folder must not become a bridge for a child that escapes.
    test("refuses an escaping child even below a valid folder", async () => {
      const child = GenaraFile(comp("../../escaped-child.txt", "e"), []);
      const folder = GenaraFolder(comp("ok", "o"), [child]);
      await expect(folder.writeToDisk(tmp)).rejects.toThrow(
        "Refusing to write outside the output directory",
      );
    });

    test("propagates a failing child's rejection", async () => {
      const child: WriteableChild = {
        type: "file",
        name: comp("boom", "b")(),
        writeToDisk: async () => {
          throw new Error("child failed");
        },
      };
      const folder = GenaraFolder(comp("badfolder", "x"), [child]);
      await expect(folder.writeToDisk(tmp)).rejects.toThrow("child failed");
    });
  });
});
