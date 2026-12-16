import { apiErrorCode } from "@/utils/apiError";

// Every "no such project" verdict lands on the same page.
const UNAVAILABLE_CODES = new Set([
  "ERR_PROJECT_NOT_FOUND",
  "ERR_NOT_FOUND",
]);

// Only a backend verdict hides the project: a timeout or 500 is not "gone".
export function isProjectUnavailable(error: unknown): boolean {
  if (!error) return false;

  const code = apiErrorCode(error);
  return code !== undefined && UNAVAILABLE_CODES.has(code);
}
