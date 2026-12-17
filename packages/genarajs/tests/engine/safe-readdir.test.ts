import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { safeReaddir } from "@/engine/safe-readdir";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-safereaddir-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("safeReaddir", () => {
  describe("positive", () => {
    test("lists the entries of an existing directory", async () => {
      await writeFile(path.join(tmp, "a.txt"), "x");
      expect(await safeReaddir(tmp)).toContain("a.txt");
    });

    test("returns an empty array for a missing directory (ENOENT)", async () => {
      expect(await safeReaddir(path.join(tmp, "nope"))).toEqual([]);
    });
  });

  describe("negative", () => {
    test("rethrows non-ENOENT errors (ENOTDIR on a file path)", async () => {
      const file = path.join(tmp, "not-a-dir");
      await writeFile(file, "x");
      await expect(safeReaddir(file)).rejects.toThrow();
    });
  });
});
