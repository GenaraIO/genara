import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, mkdir, realpath, rename, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ensureFolderName } from "@/engine/ensure-folder-name";

let tmp: string;
beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-foldername-"));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const freshDir = async (name: string) => {
  const dir = path.join(tmp, name);
  await mkdir(dir, { recursive: true });
  return dir;
};

describe("ensureFolderName", () => {
  describe("positive", () => {
    test("returns the directory unchanged when the name already matches", async () => {
      const dir = await freshDir("match");
      expect(await ensureFolderName(dir, "match", false)).toBe(dir);
    });

    test("renames the directory when allowed and returns the new path", async () => {
      const dir = await freshDir("old-name");
      const renamed = await ensureFolderName(dir, "new-name", true);
      expect(path.basename(renamed)).toBe("new-name");
      expect((await stat(renamed)).isDirectory()).toBe(true);
    });
  });

  describe("negative", () => {
    test.each([["../escaped"], ["a/b"], [".."], ["."], [""]])(
      "refuses the non-segment root name %p even with renaming enabled",
      async (name) => {
        const dir = await freshDir(`seg-${name.replace(/[^a-z]/g, "_")}`);
        await expect(ensureFolderName(dir, name, true)).rejects.toThrow(
          "must be a single path segment",
        );
      },
    );

    test("throws on a mismatch when renaming is disabled", async () => {
      const dir = await freshDir("nope");
      await expect(ensureFolderName(dir, "other", false)).rejects.toThrow(
        "does not match template root",
      );
    });
  });

  describe("working directory inside the folder", () => {
    // Windows refuses to rename the working directory of a running process: emulate it.
    const windowsRename = async (from: string, to: string): Promise<void> => {
      const cwd = process.cwd();
      if (cwd === from || cwd.startsWith(from + path.sep)) {
        throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
      }
      await rename(from, to);
    };

    test("steps out for the rename and ends in the renamed folder", async () => {
      const dir = await realpath(await freshDir("busy-old"));
      const before = process.cwd();
      process.chdir(dir);
      try {
        const renamed = await ensureFolderName(dir, "busy-new", true, windowsRename);
        expect(process.cwd()).toBe(await realpath(renamed));
      } finally {
        process.chdir(before);
      }
    });

    test("keeps the position below the folder", async () => {
      const dir = await realpath(await freshDir("deep-old"));
      await mkdir(path.join(dir, "a", "b"), { recursive: true });
      const before = process.cwd();
      process.chdir(path.join(dir, "a", "b"));
      try {
        const renamed = await ensureFolderName(dir, "deep-new", true, windowsRename);
        expect(process.cwd()).toBe(path.join(await realpath(renamed), "a", "b"));
      } finally {
        process.chdir(before);
      }
    });

    test("goes back where it was when the rename fails, and leaves a foreign cwd alone", async () => {
      const dir = await realpath(await freshDir("fail-old"));
      const before = process.cwd();
      process.chdir(dir);
      try {
        await expect(
          ensureFolderName(dir, "fail-new", true, async () => {
            throw new Error("boom");
          }),
        ).rejects.toThrow("boom");
        expect(process.cwd()).toBe(dir);
      } finally {
        process.chdir(before);
      }
      const other = await freshDir("elsewhere");
      await ensureFolderName(other, "elsewhere-new", true, windowsRename);
      expect(process.cwd()).toBe(before);
    });
  });
});
