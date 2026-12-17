import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertTargetWriteable } from "@/engine/assert-target-writeable";
import { GENARA_DIR_NAME } from "@/engine/engine-constants";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-writeable-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const freshDir = async (name: string) => {
  const dir = path.join(tmp, name);
  await mkdir(dir, { recursive: true });
  return dir;
};

describe("assertTargetWriteable", () => {
  describe("positive", () => {
    test("resolves for a directory that only holds the .genara folder", async () => {
      const dir = await freshDir("only-genara");
      await mkdir(path.join(dir, GENARA_DIR_NAME), { recursive: true });
      await expect(assertTargetWriteable(dir, false)).resolves.toBeUndefined();
    });

    test("resolves for a non-empty directory when override is true", async () => {
      const dir = await freshDir("override");
      await writeFile(path.join(dir, "existing.txt"), "x");
      await expect(assertTargetWriteable(dir, true)).resolves.toBeUndefined();
    });
  });

  describe("negative", () => {
    test("throws for a non-empty directory without override", async () => {
      const dir = await freshDir("dirty");
      await writeFile(path.join(dir, "existing.txt"), "x");
      await expect(assertTargetWriteable(dir, false)).rejects.toThrow(
        "not empty",
      );
    });
  });
});
