import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

// `onCreated?.(await create())` never runs create() when onCreated is missing: JavaScript skips the arguments too.
// Accepts an optional call whose arguments start with await, also on the next line; rejects await deeper inside.
const SKIPPED_AWAIT = /\?\.\(\s*await\b/;

test("no optional call awaits its work in its own arguments", async () => {
  const found: string[] = [];
  for await (const file of new Glob("**/*.{ts,tsx}").scan(import.meta.dir)) {
    if (!file.endsWith(".test.ts") && SKIPPED_AWAIT.test(await Bun.file(join(import.meta.dir, file)).text())) found.push(file);
  }
  expect(found).toEqual([]);
});
