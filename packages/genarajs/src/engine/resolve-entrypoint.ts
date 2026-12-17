import path from "node:path";
import { ENTRYPOINT_FILE } from "./engine-constants";
import { safeReaddir } from "./safe-readdir";

/** Resolve the entrypoint module path, throwing if the template is invalid. */
export async function resolveEntrypoint(genaraDir: string): Promise<string> {
  const entrypoint = path.join(genaraDir, ENTRYPOINT_FILE);
  const entries = await safeReaddir(genaraDir);
  if (!entries.includes(ENTRYPOINT_FILE)) {
    throw new Error(
      `Could not find "${ENTRYPOINT_FILE}" in "${genaraDir}". ` +
        `Is this a valid genara template?`,
    );
  }
  return entrypoint;
}
