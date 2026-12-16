export const namePattern: RegExp = /^[a-zA-Z0-9\s\-_.]+$/;
export const idPattern: RegExp = /^[a-zA-Z0-9\-_]+$/;
// RFC 3986 pchar (section 3.3): unreserved / pct-encoded / sub-delims / ":" / "@".
// Fix per Q9 decision 2026-08-11 (breaking changes and migration allowed), see
// open-libraries-project-specification-ts-src-types-helpers-regex-validation-patterns.md.
// The previous version let `{`/`}` through (RFC 6570 template characters, unknown to RFC 3986).
// It rejected pct-encoded (`%20`), `~`, `@` and the sub-delims, although the error message at
// endpoint.ts:52 promises "must be a valid URL path".
// RFC 3986 syntactically allows dot segments (`.`/`..` are valid pchar runs).
// Whether `/../` should be banned as a separate business rule is a different question, not decided here.
export const pathPattern: RegExp =
  /^\/(?:(?:[a-zA-Z0-9\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})*\/)*(?:[a-zA-Z0-9\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})*$/;
export const versionPattern: RegExp = /^\d+\.\d+\.\d+$/;
// Allow letters, numbers, emojis, underscores, hyphens, plus signs, and spaces.
// `\p{Emoji}` matched ASCII digits plus `#`/`*` and missed real multi-codepoint emoji sequences (ZWJ/VS16).
// `\p{Extended_Pictographic}` (Unicode UTS 51) is the property this comment actually describes.
// But a ZWJ sequence (e.g. the "family" emoji, U+1F468 U+200D U+1F469 U+200D U+1F467)
// or a base+variation-selector pair (U+2764 U+FE0F) passes per codepoint only if the joiner (U+200D)
// and the variation selector (U+FE0F) are themselves in the allowed class.
// Neither has the Extended_Pictographic property.
// Fix per Q9 decision 2026-08-11. At the time of the fix there were 0 internal uses (public export only).
export const SAFE_PATH_CHARS: RegExp = new RegExp(
  "^[\\p{L}\\p{N}\\p{Extended_Pictographic}\\u200D\\uFE0F_]" +
    "[\\p{L}\\p{N}\\p{Extended_Pictographic}\\u200D\\uFE0F_\\-+ ]*$",
  "u",
);

// Allow numbers and dots
export const SAFE_VERSION_CHARS: RegExp = /^[\p{L}\p{N}.]+$/u;

// Allow valid API endpoint path chars: /users/:id  /users/{id}
export const SAFE_ENDPOINT_PATH_CHARS: RegExp = /^\/[\w\-.:{}/*]*$/;

// Lowercase letters, numbers, hyphens only; must start and end with alphanumeric
export const SAFE_SLUG_CHARS: RegExp = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const headerKeyPattern: RegExp = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

// An identifier, not a tchar: a field name becomes a property in generated code
// (Prisma requires `[A-Za-z][A-Za-z0-9_]*`, prisma.io/docs, read 2026-08-16)
// and the record key `field_<name>_<dataTypeId>`, which project-specification.ts checks against idPattern.
// The tchar version of 2026-08-11 excluded only the space and still let `!#$%&'*+.^\`|~` through.
// Same gap, other characters.
export const fieldNamePattern: RegExp = /^[A-Za-z_][A-Za-z0-9_]*$/;

// A role name as a token claim carries it, e.g. "admin" or "order-manager": letters, digits, "_", "-" and ".".
// It starts with a letter or digit, 1-100 chars; whitespace and quotes are rejected because it lands in generated code.
export const rolePattern: RegExp = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
