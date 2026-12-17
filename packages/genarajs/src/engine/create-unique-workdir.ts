import { mkdir } from "node:fs/promises";
import path from "node:path";

/** Create a unique, empty working directory under `baseDir`. */
export async function createUniqueWorkdir(baseDir: string): Promise<string> {
  const unique = `genara-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = path.join(baseDir, unique);
  await mkdir(dir, { recursive: true });
  return dir;
}
