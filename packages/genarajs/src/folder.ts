import { mkdir } from "fs/promises";
import { resolveInside } from "./resolve-inside";
import type { WriteableChild } from "./types/writeable-child";
import type { ComponentResultBuilder } from "./types/component-result-builder";

export function GenaraFolder(
  name: ComponentResultBuilder,
  children: WriteableChild[],
): {
  type: "folder";
  name: import("./types/component-result").ComponentResult;
  children: WriteableChild[];
  writeToDisk: (outputDir: string) => Promise<void>;
} {
  const _name = name();
  return {
    type: "folder" as const,
    name: _name,
    children,
    writeToDisk: async (outputDir: string) => {
      const dirPath = resolveInside(outputDir, _name.toString());
      await mkdir(dirPath, { recursive: true });
      for (const child of children) {
        await child.writeToDisk(dirPath);
      }
    },
  };
}
