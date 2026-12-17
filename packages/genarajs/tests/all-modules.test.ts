import { test, expect } from "bun:test";
import { resolve } from "node:path";

// Runs only as a `node --permission` child (run-sandboxed-template-init); importing it here starts main() and waits on stdin.
const CHILD_PROCESS_ENTRIES = ["src/engine/sandbox-runner.ts"];

// bun only counts files a test loads, so an unloaded module could never miss the 100% threshold.
test("every source module loads, so coverage sees all of them", async () => {
  const root = resolve(import.meta.dir, "..");
  const files = (await Array.fromAsync(new Bun.Glob("src/**/*.ts").scan({ cwd: root }))).filter(
    (file) => !CHILD_PROCESS_ENTRIES.includes(file),
  );

  for (const file of files) {
    await import(resolve(root, file));
  }

  expect(files.length).toBeGreaterThan(40);
});
