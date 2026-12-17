import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeTreeContents } from "@/engine/write-tree-contents";
import type { WriteableChild } from "@/types/writeable-child";
import type { RenderedFolder } from "@/engine/rendered-folder";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-writetree-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const fileChild = (name: string, body: string): WriteableChild => ({
  type: "file",
  name: { toString: () => name } as WriteableChild["name"],
  writeToDisk: async (dir) => {
    await writeFile(path.join(dir, name), body);
  },
});

describe("writeTreeContents", () => {
  describe("positive", () => {
    test("creates the target directory and writes each child into it", async () => {
      const target = path.join(tmp, "out"); // does not exist yet -> exercises mkdir
      const tree: RenderedFolder = {
        type: "folder",
        name: { toString: () => "root" } as RenderedFolder["name"],
        children: [fileChild("a.txt", "A"), fileChild("b.txt", "B")],
        writeToDisk: async () => {},
      };

      await writeTreeContents(tree, target);

      expect(await readFile(path.join(target, "a.txt"), "utf8")).toBe("A");
      expect(await readFile(path.join(target, "b.txt"), "utf8")).toBe("B");
    });
  });

  describe("negative", () => {
    test("propagates a failing child's rejection", async () => {
      const failing: WriteableChild = {
        type: "file",
        name: { toString: () => "boom" } as WriteableChild["name"],
        writeToDisk: async () => {
          throw new Error("child boom");
        },
      };
      const tree: RenderedFolder = {
        type: "folder",
        name: { toString: () => "root" } as RenderedFolder["name"],
        children: [failing],
        writeToDisk: async () => {},
      };

      await expect(
        writeTreeContents(tree, path.join(tmp, "boom-out")),
      ).rejects.toThrow("child boom");
    });
  });
});
