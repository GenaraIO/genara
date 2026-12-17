import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtemp, realpath, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { GenaraEngine } from "@/engine/genara-engine";
import { ENTRYPOINT_FILE, GENARA_DIR_NAME } from "@/engine/engine-constants";

/** A self-contained entrypoint module: it needs no library imports. */
const entrypointSrc = (rootName: string) => `
export const main = (spec) => ({
  type: "folder",
  name: { toString: () => ${JSON.stringify(rootName)} },
  children: [
    {
      type: "file",
      name: { toString: () => "hello.txt" },
      writeToDisk: async (dir) => {
        const { writeFile } = await import("node:fs/promises");
        const { join } = await import("node:path");
        await writeFile(join(dir, "hello.txt"), "hi");
      },
    },
  ],
  writeToDisk: async () => {},
});
`;

const writeGenara = async (projectDir: string, rootName: string) => {
  const genara = path.join(projectDir, GENARA_DIR_NAME);
  await mkdir(genara, { recursive: true });
  await writeFile(path.join(genara, ENTRYPOINT_FILE), entrypointSrc(rootName));
};

let tmp: string;
let cwd0: string;
beforeEach(async () => {
  cwd0 = process.cwd();
  // realpath: macOS tmpdir is a /var -> /private/var symlink, and both cwd and the permission model see the real path
  tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), "genara-engine-")));
});
afterEach(async () => {
  process.chdir(cwd0);
  await rm(tmp, { recursive: true, force: true });
});

describe("GenaraEngine", () => {
  describe("renderTemplateInProjectFolder", () => {
    // Regression 2026-08-09: the comment at step 4a promises "validate the folder name up front so we never write half a tree".
    // The segment check ran only in ensureFolderName, after writeTreeContents.
    // A template root name with `../` had already written its tree to disk before anyone rejected it. The second expect is the real test.
    test("rejects a traversing root name BEFORE anything is written", async () => {
      const projectDir = path.join(tmp, "myservice");
      await mkdir(projectDir, { recursive: true });
      await writeGenara(projectDir, "../escaped");
      process.chdir(projectDir);

      await expect(
        new GenaraEngine().renderTemplateInProjectFolder(
          { name: "myservice" },
          { renameRootFolder: true },
        ),
      ).rejects.toThrow("must be a single path segment");

      await expect(
        readFile(path.join(projectDir, "hello.txt"), "utf8"),
      ).rejects.toThrow();
    });

    test("renders ./.genara into the current folder when names match", async () => {
      const projectDir = path.join(tmp, "myservice");
      await mkdir(projectDir, { recursive: true });
      await writeGenara(projectDir, "myservice");
      process.chdir(projectDir);

      const result = await new GenaraEngine().renderTemplateInProjectFolder({
        name: "myservice",
      });

      expect(result.rootName).toBe("myservice");
      expect(result.outputDir).toBe(projectDir);
      expect(await readFile(path.join(projectDir, "hello.txt"), "utf8")).toBe(
        "hi",
      );
    });

    test("throws when the folder name does not match and renaming is off", async () => {
      const projectDir = path.join(tmp, "wrong-name");
      await mkdir(projectDir, { recursive: true });
      await writeGenara(projectDir, "right-name");
      process.chdir(projectDir);

      await expect(
        new GenaraEngine().renderTemplateInProjectFolder({}),
      ).rejects.toThrow("does not match");
    });

    test("throws when the target directory is not empty", async () => {
      const projectDir = path.join(tmp, "dirty");
      await mkdir(projectDir, { recursive: true });
      await writeGenara(projectDir, "dirty");
      await writeFile(path.join(projectDir, "leftover.txt"), "x");
      process.chdir(projectDir);

      await expect(
        new GenaraEngine().renderTemplateInProjectFolder({ name: "dirty" }),
      ).rejects.toThrow("not empty");
    });
  });

  describe("renderTemplate", () => {
    // A unique workdir never matches the template root name, so without
    // renameRootFolder the flow must reject after cloning + running init.
    // (We assert the throw rather than the rename because renaming a workdir
    // whose just-imported entrypoint is still held open is not permitted on
    // Windows — the rename path itself is covered by ensure-folder-name tests.)
    test("clones a git template, runs init, then rejects on a name mismatch", async () => {
      const srcRepo = path.join(tmp, "src-repo");
      await mkdir(srcRepo, { recursive: true });
      await writeFile(
        path.join(srcRepo, ENTRYPOINT_FILE),
        entrypointSrc("cloned-service"),
      );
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

      // Workdirs are created under cwd, so run from inside the temp dir.
      process.chdir(tmp);

      await expect(
        new GenaraEngine().renderTemplate({}, srcRepo),
      ).rejects.toThrow("does not match");
      // Explicit timeout, like the sandbox tests: three `git` invocations plus a
      // clone plus the `node --permission` child do not fit bun's 5000ms default
      // on a cold run (https://bun.com/docs/test/writing, read 2026-08-12).
      // Observed exactly once at 5020.09ms on 2026-08-12 — the abort surfaced as
      // a confusing "expect(received).toThrow(expected)", not as a timeout.
    }, 30_000);
  });
});
