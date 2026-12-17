import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile, readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  runSandboxedTemplateInit,
  resolveRunnerFrom,
} from "@/engine/run-sandboxed-template-init";

const runnerPath = (): string =>
  fileURLToPath(
    resolveRunnerFrom(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    ).runnerUrl,
  );

let tmp: string;
let genaraDir: string;
let projectDir: string;
let outsideFile: string;

beforeEach(async () => {
  // realpath: macOS tmpdir is a /var -> /private/var symlink, and both cwd and the permission model see the real path
  tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), "genara-sandbox-")));
  genaraDir = path.join(tmp, "genara");
  projectDir = path.join(tmp, "root");
  await mkdir(genaraDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });
  outsideFile = path.join(tmp, "escaped.txt");
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const fixture = async (src: string): Promise<string> => {
  const file = path.join(genaraDir, "entry.ts");
  await writeFile(file, src);
  return file;
};

// writeTreeContents only calls each CHILD's writeToDisk, never the root's own
// (see write-tree-contents.ts) — so the fixture's actual disk activity has to
// live on a child node, exactly like a real GenaraFile/GenaraFolder would.
const okTree = (childWriteToDisk: string) => `
  export default (spec) => ({
    type: "folder",
    name: { toString: () => "root" },
    children: [
      {
        type: "file",
        name: { toString: () => "child" },
        writeToDisk: ${childWriteToDisk},
      },
    ],
    writeToDisk: async () => {},
  });
`;

describe("runSandboxedTemplateInit", () => {
  test(
    "runs the default export, writes the tree it returns into projectDir",
    async () => {
      const f = await fixture(
        okTree(`async (outputDir) => {
          const fs = await import("node:fs/promises");
          const path = await import("node:path");
          await fs.writeFile(path.join(outputDir, "hello.txt"), "hi");
        }`),
      );
      const result = await runSandboxedTemplateInit(
        f,
        {},
        projectDir,
        genaraDir,
        false,
      );
      expect(result.rootName).toBe("root");
      expect(await readFile(path.join(projectDir, "hello.txt"), "utf8")).toBe(
        "hi",
      );
    },
    20_000,
  );

  test(
    "falls back to the named 'main' export",
    async () => {
      const f = await fixture(`
        export const main = (spec) => ({
          type: "folder",
          name: { toString: () => "root" },
          children: [],
          writeToDisk: async () => {},
        });
      `);
      const result = await runSandboxedTemplateInit(
        f,
        {},
        projectDir,
        genaraDir,
        false,
      );
      expect(result.rootName).toBe("root");
    },
    20_000,
  );

  test(
    "throws when no init function is exported",
    async () => {
      const f = await fixture(`export const value = 1;`);
      await expect(
        runSandboxedTemplateInit(f, {}, projectDir, genaraDir, false),
      ).rejects.toThrow("must export an init function");
    },
    20_000,
  );

  test(
    "throws when the init result is not a folder tree",
    async () => {
      const f = await fixture(
        `export const main = () => ({ type: "file" });`,
      );
      await expect(
        runSandboxedTemplateInit(f, {}, projectDir, genaraDir, false),
      ).rejects.toThrow("did not return a folder tree");
    },
    20_000,
  );

  test(
    "throws on a root name mismatch and writes nothing",
    async () => {
      const f = await fixture(
        okTree(`async (outputDir) => {
          const fs = await import("node:fs/promises");
          const path = await import("node:path");
          await fs.writeFile(path.join(outputDir, "hello.txt"), "hi");
        }`),
      );
      // projectDir's basename is "root" already in most cases here, so force
      // a mismatch by pointing at a differently-named directory instead.
      const mismatchedDir = path.join(tmp, "not-root");
      await mkdir(mismatchedDir, { recursive: true });
      await expect(
        runSandboxedTemplateInit(f, {}, mismatchedDir, genaraDir, false),
      ).rejects.toThrow("does not match");
      expect(existsSync(path.join(mismatchedDir, "hello.txt"))).toBe(false);
    },
    20_000,
  );

  test(
    "SECURITY: a write outside projectDir is denied by the permission model",
    async () => {
      const f = await fixture(
        okTree(`async () => {
          const fs = await import("node:fs/promises");
          await fs.writeFile(${JSON.stringify(outsideFile)}, "pwned");
        }`),
      );
      await expect(
        runSandboxedTemplateInit(f, {}, projectDir, genaraDir, false),
      ).rejects.toThrow();
      expect(existsSync(outsideFile)).toBe(false);
    },
    20_000,
  );

  test(
    "SECURITY: spawning a child process is denied by the permission model",
    async () => {
      const markerFile = path.join(projectDir, "spawned.txt");
      const f = await fixture(
        okTree(`async () => {
          const cp = await import("node:child_process");
          cp.execSync(${JSON.stringify(`node -e "require('fs').writeFileSync(${JSON.stringify(markerFile)}, 'pwned')"`)});
        }`),
      );
      // Asserting the REASON, not just "it threw": under bun's `node` shim this
      // command fails on its own ("does not support a repl"), so a bare
      // rejects.toThrow() passed even where the permission model was absent
      // entirely and the sandbox was a no-op (measured 2026-08-12 in
      // oven/bun:1.3.14 — the CI image at the time). ERR_ACCESS_DENIED's message
      // is the one thing only the permission model produces:
      // "Access to this API has been restricted. Use --allow-child-process to
      // manage permissions." (node v24.18.1, measured the same day).
      await expect(
        runSandboxedTemplateInit(f, {}, projectDir, genaraDir, false),
      ).rejects.toThrow("--allow-child-process");
      expect(existsSync(markerFile)).toBe(false);
    },
    20_000,
  );

  test(
    "SECURITY: refuses to import the entrypoint at all when the permission model is off",
    async () => {
      // The guard that makes the two tests above meaningful: without it, an
      // unsandboxed runtime renders happily and nothing says so. Driven by
      // spawning the runner directly WITHOUT --permission, because that is the
      // one thing runSandboxedTemplateInit can never do.
      const marker = path.join(tmp, "unsandboxed.txt");
      const entrypoint = await fixture(
        okTree(`async () => {
          const fs = await import("node:fs/promises");
          await fs.writeFile(${JSON.stringify(marker)}, "pwned");
        }`),
      );
      const resultFile = path.join(tmp, "result.json");
      const child = spawn("node", [runnerPath()], {
        stdio: ["pipe", "ignore", "pipe"],
      });
      const stderr: Buffer[] = [];
      child.stderr.on("data", (c: Buffer) => stderr.push(c));
      child.stdin.end(
        JSON.stringify({
          entrypointHref: pathToFileURL(entrypoint).href,
          spec: {},
          projectDir,
          resultFile,
          allowRootMismatch: false,
        }),
      );
      const code: number = await new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (c) => resolve(c ?? 1));
      });
      expect(code).toBe(0);
      expect(existsSync(resultFile)).toBe(true);
      const result = JSON.parse(await readFile(resultFile, "utf8"));
      expect(result.ok).toBe(false);
      expect(result.error).toContain("not sandboxed");
      // The decisive part: the untrusted code never ran.
      expect(existsSync(marker)).toBe(false);
    },
    20_000,
  );

  test(
    "reports a crash (e.g. process.exit from the template) with its stderr, without hanging",
    async () => {
      const f = await fixture(`
        export default (spec) => {
          console.error("dying on purpose");
          process.exit(1);
        };
      `);
      await expect(
        runSandboxedTemplateInit(f, {}, projectDir, genaraDir, false),
      ).rejects.toThrow("dying on purpose");
    },
    20_000,
  );

  test(
    "allows a root name mismatch when allowRootMismatch is set",
    async () => {
      const f = await fixture(
        okTree(`async (outputDir) => {
          const fs = await import("node:fs/promises");
          const path = await import("node:path");
          await fs.writeFile(path.join(outputDir, "hello.txt"), "hi");
        }`),
      );
      const mismatchedDir = path.join(tmp, "not-root-2");
      await mkdir(mismatchedDir, { recursive: true });
      const result = await runSandboxedTemplateInit(
        f,
        {},
        mismatchedDir,
        genaraDir,
        true,
      );
      expect(result.rootName).toBe("root");
      expect(
        await readFile(path.join(mismatchedDir, "hello.txt"), "utf8"),
      ).toBe("hi");
    },
    20_000,
  );
});

// Both arms in one run: which one the real package takes depends on whether
// `bun run build` happened, so neither is reachable from the other's side.
describe("resolveRunnerFrom", () => {
  test("prefers the built runner when dist/ carries one", async () => {
    const pkgRoot = path.join(tmp, "pkg-built");
    await mkdir(path.join(pkgRoot, "dist", "engine"), { recursive: true });
    await writeFile(
      path.join(pkgRoot, "dist", "engine", "sandbox-runner.js"),
      "",
    );
    const { runnerUrl, ownCodeDir } = resolveRunnerFrom(pkgRoot);
    expect(ownCodeDir).toBe(path.join(pkgRoot, "dist"));
    expect(fileURLToPath(runnerUrl)).toBe(
      path.join(pkgRoot, "dist", "engine", "sandbox-runner.js"),
    );
  });

  test("falls back to the TypeScript source when there is no build", () => {
    const pkgRoot = path.join(tmp, "pkg-unbuilt");
    const { runnerUrl, ownCodeDir } = resolveRunnerFrom(pkgRoot);
    expect(ownCodeDir).toBe(path.join(pkgRoot, "src"));
    expect(fileURLToPath(runnerUrl)).toBe(
      path.join(pkgRoot, "src", "engine", "sandbox-runner.ts"),
    );
  });
});
