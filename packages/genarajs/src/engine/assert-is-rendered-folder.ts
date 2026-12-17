import type { RenderedFolder } from "./rendered-folder";

/** Narrow an unknown init result to a writeable folder tree. */
export function assertIsRenderedFolder(
  value: unknown,
): asserts value is RenderedFolder {
  const tree = value as Partial<RenderedFolder> | null | undefined;
  if (
    !tree ||
    tree.type !== "folder" ||
    !Array.isArray(tree.children) ||
    typeof tree.writeToDisk !== "function" ||
    !tree.name
  ) {
    throw new Error(
      "Template init did not return a folder tree (expected a GenaraFolder).",
    );
  }
}
