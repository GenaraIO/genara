import type { ZodType, ZodError } from "zod";
import type { ApiResult } from "./apiHelper";

// Not a ZodError: apiErrorMessage treats anything carrying `issues` as a field error.
export class ResponseValidationError extends Error {
  readonly code = "ERR_CLIENT_INVALID_RESPONSE";
  readonly source: string;

  constructor(source: string) {
    super(`Invalid response shape from ${source}`);
    this.name = "ResponseValidationError";
    this.source = source;
  }
}

export const isResponseValidationError = (e: unknown): e is ResponseValidationError =>
  e instanceof ResponseValidationError;

// Paths and codes only — a response body can carry an email, a token or a whole project.
const issueSummary = (error: ZodError) =>
  error.issues.slice(0, 10).map((issue) => ({ path: issue.path.join("."), code: issue.code }));

/** Validates a response body; `source` names the call for the report, never user data. */
export function parseResponse<T>(schema: ZodType<T>, data: unknown, source: string): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;

  const issues = issueSummary(result.error);
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[api] ${source} returned an unexpected shape:`, issues);
  }
  console.error(new ResponseValidationError(source));
  throw new ResponseValidationError(source);
}

/** The ApiResult form: a bad shape lands in the error half instead of throwing. */
export async function parsedResult<T>(
  call: Promise<ApiResult<unknown>>,
  schema: ZodType<T>,
  source: string,
): Promise<ApiResult<T>> {
  const [error, data] = await call;
  if (error) return [error, undefined];
  try {
    return [undefined, parseResponse(schema, data, source)];
  } catch (e) {
    return [e as Error, undefined];
  }
}
