import type { z, ZodError, ZodIssue } from "zod";
import { resolveErrorText, FALLBACK_FIELD_ERROR_CODE, type ErrorCode } from "@/i18n";

export type FieldErrors = Record<string, string>;

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; errors: FieldErrors };

// Bounds come from the issue itself, so `{max}`/`{min}` in the catalog text stay in sync with the schema.
const issueParams = (issue: ZodIssue): Record<string, unknown> => ({
  max: "maximum" in issue ? issue.maximum : undefined,
  min: "minimum" in issue ? issue.minimum : undefined,
});

export const zodIssueText = (issue: ZodIssue, fallbackCode: ErrorCode): string =>
  resolveErrorText(issue.message, issueParams(issue), fallbackCode);

// Keyed by the full path (`fields.0.name`), like the backend's `details[].field`.
export const zodFieldErrors = (error: ZodError): FieldErrors => {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    if (issue.path.length === 0) continue;
    const field = issue.path.join(".");
    if (!fieldErrors[field]) fieldErrors[field] = zodIssueText(issue, FALLBACK_FIELD_ERROR_CODE);
  }
  return fieldErrors;
};

/** The `fields.<index>.<key>` details of a list, grouped by index — `{ 0: { name: "…" } }`. */
export const nestedListErrors = (
  errors: FieldErrors,
  listKey: string,
): Record<number, Record<string, string>> => {
  const byIndex: Record<number, Record<string, string>> = {};
  for (const [path, message] of Object.entries(errors)) {
    const match = new RegExp(`^${listKey}\\.(\\d+)\\.(.+)$`).exec(path);
    if (!match) continue;
    const index = Number(match[1]);
    byIndex[index] = { ...byIndex[index], [match[2]]: message };
  }
  return byIndex;
};

export const validate = <S extends z.ZodType>(
  schema: S,
  data: unknown,
): ValidationResult<z.infer<S>> => {
  const result = schema.safeParse(data);
  if (result.success) return { success: true, data: result.data };
  return { success: false, errors: zodFieldErrors(result.error) };
};

// zod 4: only wrappers (optional/nullable/default) carry `unwrap`, only ZodString carries `maxLength`.
const stringMaxLength = (schema: unknown): number | undefined => {
  const node = schema as { unwrap?: () => unknown; maxLength?: number | null };
  if (typeof node?.unwrap === "function") return stringMaxLength(node.unwrap());
  return node?.maxLength ?? undefined;
};

/** `fieldLimits(projectSchema.shape).description`: read counter bounds from the schema, never repeat them in JSX. */
export const fieldLimits = <S extends Record<string, unknown>>(
  shape: S,
): { [K in keyof S]: number | undefined } => {
  const limits = {} as { [K in keyof S]: number | undefined };
  for (const key of Object.keys(shape) as (keyof S)[]) limits[key] = stringMaxLength(shape[key]);
  return limits;
};
