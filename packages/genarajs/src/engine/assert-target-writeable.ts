import { GENARA_DIR_NAME } from "./engine-constants";
import { safeReaddir } from "./safe-readdir";

/**
 * Throw if `targetDir` already contains files (ignoring the template folder
 * itself), unless `override` is set.
 */
export async function assertTargetWriteable(
  targetDir: string,
  override: boolean,
): Promise<void> {
  if (override) return;
  const entries = (await safeReaddir(targetDir)).filter(
    (name) => name !== GENARA_DIR_NAME,
  );
  if (entries.length > 0) {
    throw new Error(
      `Target directory "${targetDir}" is not empty ` +
        `(${entries.join(", ")}). Pass override to render anyway.`,
    );
  }
}
