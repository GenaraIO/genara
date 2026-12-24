import { describe, expect, it } from "bun:test";
import { readStack } from "./stack";
import type { PluginManifest } from "./types";

const catalog = [
  { id: "genara/typescript", category: "language", contributes: { runtime: { language: "typescript" } } },
  { id: "genara/prettier", category: "tooling" },
] as unknown as PluginManifest[];

describe("the stack of a project", () => {
  it("names a plugin once, by its path or by the pin of the platform, and skips one the catalog lacks", () => {
    const pins = ["genara/typescript", "027bd348-7ed2-4d31-8ab2-e85d5cf965a9/typescript", "genara/prettier", "genara/unknown"];
    expect(readStack(pins, catalog).map((entry) => [entry.kind, entry.id])).toEqual([["language", "typescript"]]);
  });
});
