import path from "path";

// File and folder names come from the project spec, which is user data: `path.join`
// walks straight out of the output directory when a name contains `../`. Throws
// instead of skipping — a generator that silently drops a node emits a half-built
// service that looks successful.
export function resolveInside(root: string, name: string): string {
  const base = path.resolve(root);
  const target = path.resolve(base, name);

  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error(
      `Refusing to write outside the output directory: ${name}`,
    );
  }

  return target;
}
