import { z } from "zod";
import type { ErrorCode } from "../schemas/error-code";

// Re-exported, never hand-copied: a stale copy once accepted `#` that the server rejected.
import {
  SAFE_PATH_CHARS,
  SAFE_VERSION_CHARS,
  SAFE_ENDPOINT_PATH_CHARS,
  SAFE_SLUG_CHARS,
} from "@genara-io/model";

export { SAFE_PATH_CHARS, SAFE_VERSION_CHARS, SAFE_ENDPOINT_PATH_CHARS, SAFE_SLUG_CHARS };

export const SQL_INJECTION_CHARS = /['";/*\\`<>@#$%&\^()\[\]{}|~=+:\-]/;
export const HTML_INJECTION_CHARS = /<\/?[^>]+(>|$)/;

export const SAFE_IDENTIFIER_CHARS = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Mirrors the project-service blacklist so the frontend rejects exactly what the backend does.
const INVISIBLE_CONTROL_SOURCE =
  "[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F" +
  "\\u00AD\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2028\\u2029" +
  "\\u2060-\\u2064\\u2066-\\u206F\\uFEFF\\uFFF9-\\uFFFB\\u{E0000}-\\u{E007F}]";

export const INVISIBLE_CONTROL_CHARS = new RegExp(INVISIBLE_CONTROL_SOURCE, "u");

const INJECTION_PATTERNS = {
  sql: (v: string) => !SQL_INJECTION_CHARS.test(v),
  html: (v: string) => !HTML_INJECTION_CHARS.test(v),
  path: (v: string) => SAFE_PATH_CHARS.test(v),
  version: (v: string) => SAFE_VERSION_CHARS.test(v),
  "endpoint-path": (v: string) => SAFE_ENDPOINT_PATH_CHARS.test(v),
  slug: (v: string) => SAFE_SLUG_CHARS.test(v),
  identifier: (v: string) => SAFE_IDENTIFIER_CHARS.test(v),
} as const;

const hasNoInvisibleControlChars = (v: string) => !INVISIBLE_CONTROL_CHARS.test(v);

// What each pattern above lets through, in words: a refusal names it as params.reason, so a caller without the form knows what to change.
export const ALLOWED_CHARACTERS: Record<keyof typeof INJECTION_PATTERNS, string> = {
  sql: "not allowed: ' \" ; / * \\ ` < > @ # $ % & ^ ( ) [ ] { } | ~ = + : -",
  html: "not allowed: HTML tags",
  path: "allowed: letters of any script, digits, emoji and _; after the first character also -, + and spaces",
  version: "allowed: letters, digits and .",
  "endpoint-path": "allowed: a leading / then A-Z, a-z, digits and _ - . : { } / *",
  slug: "allowed: a-z and digits, single dashes between them",
  identifier: "allowed: A-Z, a-z, digits and _, not starting with a digit",
};

// The charset check of a type, its code as the message and the allowed characters as params.reason.
const checkCharset = (injectionType: keyof typeof INJECTION_PATTERNS, code: ErrorCode) =>
  [INJECTION_PATTERNS[injectionType], { message: code, params: { reason: ALLOWED_CHARACTERS[injectionType] } }] as const;

// Rejects instead of repairing, mirroring the backend: silently mutating an identifier would be wrong.
export const safeStringSchema = (
  injectionType: keyof typeof INJECTION_PATTERNS = "sql",
  invalidCode: ErrorCode = "ERR_INVALID_CHARACTERS",
) =>
  z
    .string()
    .trim()
    .refine(hasNoInvisibleControlChars, "ERR_INVALID_INVISIBLE_CHARACTERS")
    .refine(...checkCharset(injectionType, invalidCode));

// Length before charset: zod runs checks in order, and the whitelist would reject "" as "invalid characters".
export const boundedSafeString = ({
  injectionType,
  max,
  requiredCode,
  tooLongCode,
  invalidCode = "ERR_INVALID_CHARACTERS",
}: {
  injectionType: keyof typeof INJECTION_PATTERNS;
  max: number;
  requiredCode: ErrorCode;
  tooLongCode: ErrorCode;
  invalidCode?: ErrorCode;
}) =>
  z
    .string()
    .trim()
    .min(1, requiredCode)
    .max(max, tooLongCode)
    .refine(hasNoInvisibleControlChars, "ERR_INVALID_INVISIBLE_CHARACTERS")
    .refine(...checkCharset(injectionType, invalidCode));

// Mirror of the project-service `urlPathSchema`.
export const urlPathSchema = ({
  max,
  requiredCode,
  tooLongCode,
  missingSlashCode,
  invalidCode = "ERR_INVALID_CHARACTERS",
}: {
  max: number;
  requiredCode: ErrorCode;
  tooLongCode: ErrorCode;
  missingSlashCode: ErrorCode;
  invalidCode?: ErrorCode;
}) =>
  z
    .string()
    .trim()
    .min(1, requiredCode)
    .max(max, tooLongCode)
    .superRefine((value, ctx) => {
      if (value.length === 0) return;

      if (INVISIBLE_CONTROL_CHARS.test(value)) {
        ctx.addIssue({ code: "custom", message: "ERR_INVALID_INVISIBLE_CHARACTERS" });
        return;
      }

      if (!value.startsWith("/")) {
        ctx.addIssue({ code: "custom", message: missingSlashCode });
        return;
      }

      if (!SAFE_ENDPOINT_PATH_CHARS.test(value)) {
        ctx.addIssue({ code: "custom", message: invalidCode, params: { reason: ALLOWED_CHARACTERS["endpoint-path"] } });
      }
    });

// Mirrors the backend `freeTextSchema`: rejects, never rewrites (rewriting mangled text like `a<b && b>c`).
export const freeTextSchema = (maxLength: number, tooLongCode?: ErrorCode) =>
  z
    .string()
    .trim()
    .max(maxLength, tooLongCode)
    .refine(hasNoInvisibleControlChars, "ERR_INVALID_INVISIBLE_CHARACTERS");
