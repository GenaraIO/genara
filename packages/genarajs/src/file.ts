import { writeFile } from "fs/promises";
import { resolveInside } from "./resolve-inside";
import type { ComponentResultBuilder } from "./types/component-result-builder";
import type { ComponentResult } from "./types/component-result";

export function GenaraFile(
  name: ComponentResultBuilder,
  components: ComponentResultBuilder[],
): {
  type: "file";
  name: ComponentResult;
  components: ComponentResultBuilder[];
  writeToDisk: (outputDir: string) => Promise<void>;
} {
  let out = "";
  let regex = "";
  for (const component of components) {
    out += component().toString();
    regex += component().regex.source;
  }
  const _name = name();
  return {
    type: "file" as const,
    name: _name,
    components,
    writeToDisk: async (outputDir: string): Promise<void> => {
      const filePath = resolveInside(outputDir, _name.toString());
      await writeFile(filePath, out, { encoding: "utf8" });
      await writeFile(filePath + ".regex", regex, { encoding: "utf8" });
    },
  };
}
