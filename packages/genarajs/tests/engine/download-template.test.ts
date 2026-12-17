import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { downloadTemplate } from "@/engine/download-template";

let tmp: string;
let srcRepo: string;

beforeAll(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "genara-download-"));
  // Build a local git repository to act as the template "remote".
  srcRepo = path.join(tmp, "src-repo");
  await mkdir(srcRepo, { recursive: true });
  await writeFile(path.join(srcRepo, "template.txt"), "from template");
  execFileSync("git", ["init", "-q", srcRepo]);
  execFileSync("git", ["-C", srcRepo, "add", "."]);
  execFileSync("git", [
    "-C",
    srcRepo,
    "-c",
    "user.email=t@t.t",
    "-c",
    "user.name=t",
    "commit",
    "-q",
    "-m",
    "init",
  ]);
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("downloadTemplate", () => {
  describe("positive", () => {
    test("clones a git template into the destination", async () => {
      const dest = path.join(tmp, "cloned");
      await downloadTemplate(srcRepo, dest);
      expect(await readFile(path.join(dest, "template.txt"), "utf8")).toBe(
        "from template",
      );
    });
  });

  describe("negative", () => {
    test("rejects when the source repository does not exist", async () => {
      const dest = path.join(tmp, "fail");
      await expect(
        downloadTemplate(path.join(tmp, "missing-repo"), dest),
      ).rejects.toThrow();
    });

    // F-LIB-06 (2026-08-09): without the `--` terminator, `git` reads this value as an option and runs the command in `--upload-pack=`.
    // With `--` it is a repository path that does not exist. The clone fails, and the file the injected command would have created is not there.
    test("treats an option-shaped URL as a path, not as a git option", async () => {
      const marker = path.join(tmp, "argument-injection-marker");
      const dest = path.join(tmp, "injected");
      await expect(
        downloadTemplate(`--upload-pack=touch ${marker}`, dest),
      ).rejects.toThrow();
      expect(existsSync(marker)).toBe(false);
    });
  });
});
