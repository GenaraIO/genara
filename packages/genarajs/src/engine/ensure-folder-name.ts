import { realpath, rename } from "node:fs/promises";
import path from "node:path";

/**
 * Reject a template root name that is not a single path segment.
 *
 * Der Name kommt aus dem Template-Baum und wird weiter unten zum Ziel eines
 * `rename` — ein `../` darin verschoebe das ganze Projekt aus seinem
 * Elternverzeichnis heraus.
 *
 * Eigene Funktion seit 2026-08-09: der Aufrufer muss sie aufrufen KOENNEN, bevor
 * er schreibt. `genara-engine.ts` sagt an seiner Stelle „validate the folder
 * name up front so we never write half a tree" zu, hat die Pruefung aber erst
 * ueber `ensureFolderName` NACH `writeTreeContents` erreicht.
 */
export function assertSingleSegmentName(expectedName: string): void {
  if (
    expectedName.length === 0 ||
    expectedName === "." ||
    expectedName === ".." ||
    path.basename(expectedName) !== expectedName
  ) {
    throw new Error(
      `Template root name must be a single path segment: "${expectedName}"`,
    );
  }
}

// True when a path relative to `dir` stays at or below it (no leading "..", not absolute).
const isInside = (relative: string): boolean =>
  relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative);

/**
 * Ensure `dir` is named `expectedName`. Renames it when allowed, otherwise
 * throws on a mismatch. Returns the final directory path.
 *
 * A process whose working directory is inside `dir` steps out for the rename and
 * back in afterwards: Windows refuses to rename a running process's working
 * directory (EBUSY). `move` is the rename itself, a seam for tests.
 */
export async function ensureFolderName(
  dir: string,
  expectedName: string,
  renameRootFolder: boolean,
  move: (from: string, to: string) => Promise<void> = rename,
): Promise<string> {
  // Bleibt hier stehen, auch wenn der Aufrufer schon geprueft hat: die Funktion
  // ist fuer sich aufrufbar und darf sich nicht darauf verlassen.
  assertSingleSegmentName(expectedName);
  if (path.basename(dir) === expectedName) return dir;
  if (!renameRootFolder) {
    throw new Error(
      `Folder "${path.basename(dir)}" does not match template root ` +
        `"${expectedName}" and renameRootFolder is disabled.`,
    );
  }
  const renamed = path.join(path.dirname(dir), expectedName);
  const cwd = process.cwd();
  const below = path.relative(await realpath(dir), cwd);
  const inside = isInside(below);
  if (inside) process.chdir(path.dirname(dir));
  try {
    await move(dir, renamed);
  } catch (error) {
    if (inside) process.chdir(cwd);
    throw error;
  }
  if (inside) process.chdir(path.join(renamed, below));
  return renamed;
}
