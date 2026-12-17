import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createUniqueWorkdir } from "@/engine/create-unique-workdir";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-workdir-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("createUniqueWorkdir", () => {
  describe("positive", () => {
    test("creates a directory under the base path", async () => {
      const dir = await createUniqueWorkdir(tmp);
      expect(path.dirname(dir)).toBe(tmp);
      expect((await stat(dir)).isDirectory()).toBe(true);
    });

    test("returns a unique path on each call", async () => {
      const a = await createUniqueWorkdir(tmp);
      const b = await createUniqueWorkdir(tmp);
      expect(a).not.toBe(b);
    });
  });

  describe("negative", () => {
    test("rejects when the base path is a file, not a directory", async () => {
      const file = path.join(tmp, "iam-a-file");
      await writeFile(file, "x");
      await expect(createUniqueWorkdir(file)).rejects.toThrow();
    });
  });
});
