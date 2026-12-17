import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Runs the template's `init()` (and the disk write it produces) in a
 * `node --permission` child process (F-LIB-06, decided 2026-08-11: Node
 * Permission Model over a Worker or a container). The entrypoint comes from
 * a cloned template repo and is therefore untrusted, same as `downloadTemplate`'s
 * `templateURL` — see that file's header for the CVE background this sits next to.
 *
 * `--allow-fs-write` covers ONLY `projectDir`; there is no `--allow-child-process`,
 * `--allow-worker` or `--allow-addons`, so the template cannot re-spawn `git`,
 * spawn a worker to dodge the restriction, or load a native addon. Verified live
 * against the installed Node (v24.18.1, 2026-08-11): a denied write throws
 * `ERR_ACCESS_DENIED` before touching disk, and `child_process` is unusable even
 * without an explicit deny — `--allow-child-process` is opt-in, not opt-out.
 *
 * Requires a REAL Node >= 22.18.0 on PATH (`engines.node` in package.json) —
 * that's the version that made TypeScript type-stripping default-on, needed
 * because template entrypoints are still `.ts` files (`ENTRYPOINT_FILE`) and
 * this always spawns `node`, not the host runtime (which may be Bun).
 *
 * "REAL" is load-bearing, and `engines.node` cannot enforce it: the official bun
 * image ships a `node` that is a symlink to `bun`, which DISCARDS the
 * `--permission` flags below and reports `process.version` as `v24.3.0` while
 * being bun 1.3.14 (measured 2026-08-12 in `oven/bun:1.3.14`). The whole sandbox
 * is a no-op there. `sandbox-runner.ts` therefore checks `process.permission`
 * itself and refuses to import the untrusted entrypoint if it is absent — the
 * failure surfaces as a rejected render, not as a silently unsandboxed one.
 */
export async function runSandboxedTemplateInit<T>(
  entrypoint: string,
  spec: T,
  projectDir: string,
  genaraDir: string,
  allowRootMismatch: boolean,
): Promise<{ rootName: string }> {
  const { runnerUrl, ownCodeDir } = resolveRunnerUrl();
  const resultFile = path.join(
    projectDir,
    `.genara-sandbox-result-${process.pid}-${Date.now()}.json`,
  );

  const child = spawn(
    "node",
    [
      "--permission",
      // ownCodeDir: the runner's own (trusted) code, incl. bunup's shared
      // chunks — those are separate files on disk, not inlined into
      // sandbox-runner.js, and the permission model gates reading them too.
      `--allow-fs-read=${ownCodeDir}${path.sep}*`,
      `--allow-fs-read=${genaraDir}${path.sep}*`,
      `--allow-fs-write=${projectDir}${path.sep}*`,
      fileURLToPath(runnerUrl),
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );

  const stderrChunks: Buffer[] = [];
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

  const payload = {
    entrypointHref: pathToFileURL(entrypoint).href,
    spec,
    projectDir,
    resultFile,
    allowRootMismatch,
  };
  child.stdin.end(JSON.stringify(payload));

  const exitCode: number = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });

  if (!existsSync(resultFile)) {
    const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
    throw new Error(
      `Sandboxed template render crashed (exit ${exitCode}) before writing a result` +
        (stderr ? `:\n${stderr}` : "."),
    );
  }

  const raw = readFileSync(resultFile, "utf8");
  unlinkSync(resultFile);
  const result = JSON.parse(raw) as
    | { ok: true; rootName: string }
    | { ok: false; error: string };

  if (!result.ok) throw new Error(result.error);
  return { rootName: result.rootName };
}

/**
 * sandbox-runner.ts is a SEPARATE bunup entry (bunup.config.ts), not bundled
 * into index.js — a relative "./sandbox-runner.js" from THIS file's own
 * import.meta.url would resolve wrong once bundling collapses this file into
 * dist/index.js (the runner still lands at dist/engine/sandbox-runner.js,
 * mirroring its own source path, not a sibling of index.js). Anchor on the
 * package root instead: walk up from here to the nearest package.json (this
 * package's own, since node_modules boundaries stop the walk there for any
 * consumer), then pick dist/ or src/ depending on which actually exists.
 */
function resolveRunnerUrl(): { runnerUrl: URL; ownCodeDir: string } {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("Could not locate package.json for genarajs.");
    dir = parent;
  }
  return resolveRunnerFrom(dir);
}

// Exported so both arms stay testable: with a local `bun run build` present the
// src/ fallback is unreachable, which alone drops the run under the 100% gate.
export function resolveRunnerFrom(pkgRoot: string): {
  runnerUrl: URL;
  ownCodeDir: string;
} {
  const distDir = path.join(pkgRoot, "dist");
  const distPath = path.join(distDir, "engine", "sandbox-runner.js");
  if (existsSync(distPath))
    return { runnerUrl: pathToFileURL(distPath), ownCodeDir: distDir };
  const srcDir = path.join(pkgRoot, "src");
  return {
    runnerUrl: pathToFileURL(path.join(srcDir, "engine", "sandbox-runner.ts")),
    ownCodeDir: srcDir,
  };
}
