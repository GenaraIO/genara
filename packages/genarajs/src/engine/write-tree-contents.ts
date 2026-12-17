import { mkdir } from "node:fs/promises";
import type { RenderedFolder } from "./rendered-folder";

/** Write the children of the root template folder directly into `targetDir`. */
export async function writeTreeContents(
  tree: RenderedFolder,
  targetDir: string,
): Promise<void> {
  await mkdir(targetDir, { recursive: true });
  for (const child of tree.children) {
    await child.writeToDisk(targetDir);
  }
}
