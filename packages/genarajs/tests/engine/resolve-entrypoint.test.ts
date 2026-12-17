import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveEntrypoint } from "@/engine/resolve-entrypoint";
import { ENTRYPOINT_FILE } from "@/engine/engine-constants";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-resolve-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("resolveEntrypoint", () => {
  describe("positive", () => {
    test("returns the entrypoint path when present", async () => {
      const dir = path.join(tmp, "ok");
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, ENTRYPOINT_FILE),
        "export const main = () => {};",
      );
      expect(await resolveEntrypoint(dir)).toBe(
        path.join(dir, ENTRYPOINT_FILE),
      );
    });
  });

  describe("negative", () => {
    test("throws when the entrypoint is missing", async () => {
      const dir = path.join(tmp, "empty");
      await mkdir(dir, { recursive: true });
      await expect(resolveEntrypoint(dir)).rejects.toThrow("Could not find");
    });
  });
});
