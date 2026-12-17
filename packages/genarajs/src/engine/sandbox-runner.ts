import { writeFile } from "node:fs/promises";
import path from "node:path";
// Explicit .ts extensions: bunup resolves them for the built dist/ output
// regardless, but this file is ALSO run directly by plain `node` in dev/CI
// (no build step before `bun test`, see .gitlab-ci.yml) — and Node's ESM
// resolver, unlike Bun's, does not add an extension to a bare specifier.
import { assertIsRenderedFolder } from "./assert-is-rendered-folder.ts";
import { assertSingleSegmentName } from "./ensure-folder-name.ts";
import { writeTreeContents } from "./write-tree-contents.ts";

/**
 * Runs INSIDE a `node --permission` child process (see
 * `run-sandboxed-template-init.ts`) — everything below this point is
 * untrusted, including the tree `init()` returns and whatever its
 * `writeToDisk` closures do. `--allow-fs-write` is scoped to `projectDir`
 * only, `--allow-child-process`/`--allow-worker`/`--allow-addons` are never
 * granted, so a malicious template can write files there and nowhere else,
 * and cannot re-spawn `git` or anything else.
 *
 * That guarantee holds only if this process really IS under the Permission
 * Model, which is not a given — see `assertSandboxed` below, which verifies it
 * and refuses to import the entrypoint otherwise.
 */
type Payload = {
  entrypointHref: string;
  spec: unknown;
  projectDir: string;
  resultFile: string;
  allowRootMismatch: boolean;
};

type Result = { ok: true; rootName: string } | { ok: false; error: string };

/**
 * Refuses to run the untrusted entrypoint unless this process is ACTUALLY
 * sandboxed. Not paranoia — measured 2026-08-12: the official bun image puts a
 * `node` on PATH that is a symlink to `bun`
 * (`ln -s /usr/local/bin/bun /usr/local/bun-node-fallback-bin/node`,
 * https://github.com/oven-sh/bun/blob/main/dockerhub/debian/Dockerfile), and bun
 * DISCARDS the `--permission` flags instead of rejecting them: the child runs
 * with full rights, exit 0, a write outside `projectDir` succeeds. The sandbox
 * was silently a no-op in our own CI and only the security test noticed.
 *
 * `process.version` cannot detect this — under that shim it reports `v24.3.0`
 * while being bun 1.3.14. `process.permission` can: the Node docs
 * (https://nodejs.org/api/permissions.html, read 2026-08-12) state the object
 * exists ONLY with `--permission`/`--permission-audit` active, and under bun it
 * is `undefined`.
 *
 * A scope queried WITHOUT a reference answers "is the whole scope granted" — so
 * `has("fs.write") === true` means unrestricted writes, which is the failure we
 * are guarding against, not the success. Measured against node v24.18.1 on
 * 2026-08-12 with `--allow-fs-write=<dir>/*`: `has("fs.write")` false,
 * `has("fs.write", "<dir>/x.txt")` true, `has("fs.write", "/")` false,
 * `has("child")`/`has("worker")` false.
 */
function assertSandboxed(projectDir: string): void {
  const permission = process.permission;
  if (!permission) {
    throw new Error(
      "Refusing to render an untrusted template: this process is not sandboxed " +
        "(process.permission is undefined, so Node's Permission Model is off). " +
        `The runtime claims to be ${process.version}` +
        (typeof Bun === "undefined" ? "" : ` but is actually bun ${Bun.version}`) +
        " — genarajs needs a real Node >= 22.18.0 on PATH, not bun's `node` shim.",
    );
  }
  const wideOpen = (["fs.write", "child", "worker", "addon"] as const).filter(
    (scope) => permission.has(scope),
  );
  if (wideOpen.length > 0) {
    throw new Error(
      "Refusing to render an untrusted template: the sandbox grants " +
        `${wideOpen.join(", ")} without restriction.`,
    );
  }
  // A path INSIDE projectDir, not projectDir itself: the grant is
  // `<projectDir><sep>*`. has() is a pure path check, the file need not exist.
  if (!permission.has("fs.write", path.join(projectDir, "probe"))) {
    throw new Error(
      `Refusing to render an untrusted template: the sandbox cannot write into "${projectDir}", ` +
        "so the render would fail anyway — the --allow-fs-write scope does not match.",
    );
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function render(payload: Payload): Promise<Result> {
  // Before the import(): everything after this line is untrusted code.
  assertSandboxed(payload.projectDir);
  const mod = await import(payload.entrypointHref);
  const init =
    typeof mod.default === "function"
      ? mod.default
      : typeof mod.main === "function"
        ? mod.main
        : undefined;
  if (!init) {
    throw new Error(
      `"${payload.entrypointHref}" must export an init function (default export or "main").`,
    );
  }
  const tree = await init(payload.spec);
  assertIsRenderedFolder(tree);
  const rootName = tree.name.toString();
  assertSingleSegmentName(rootName);
  if (
    !payload.allowRootMismatch &&
    path.basename(payload.projectDir) !== rootName
  ) {
    throw new Error(
      `Project folder "${path.basename(payload.projectDir)}" does not match ` +
        `the template root "${rootName}". Enable renameRootFolder to rename it.`,
    );
  }
  await writeTreeContents(tree, payload.projectDir);
  return { ok: true, rootName };
}

async function main(): Promise<void> {
  const payload = JSON.parse(await readStdin()) as Payload;
  let result: Result;
  try {
    result = await render(payload);
  } catch (error) {
    result = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  // Written to a file, not stdout: untrusted template code may itself have
  // called console.log, which would otherwise mix into our result marker.
  await writeFile(payload.resultFile, JSON.stringify(result));
}

await main();
