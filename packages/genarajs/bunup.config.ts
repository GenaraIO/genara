import { defineConfig } from "bunup";

// Second entry (F-LIB-06, 2026-08-11): sandbox-runner.ts is spawned by `node`
// directly at runtime (run-sandboxed-template-init.ts), never imported — it
// needs its own self-contained dist file, not to be bundled into index.js.
export default defineConfig({
  entry: ["src/index.ts", "src/engine/sandbox-runner.ts"],
});
