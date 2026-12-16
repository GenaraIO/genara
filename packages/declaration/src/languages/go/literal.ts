// A UTF-16 surrogate without its partner: no Go source may hold it, so it becomes U+FFFD.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// What a string literal escapes beyond JSON: DEL and C1 controls, line and paragraph separators, bidi controls, the byte order mark.
const INVISIBLE = /[\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g;
// What a comment drops: every control character, the bidi controls and the byte order mark ("Trojan Source", CVE-2021-42574).
// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const COMMENT_INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g;
// A line break, Windows, Unix or a lone carriage return: a `//` comment ends at the first one.
const LINE_BREAK = /\r\n|\r|\n/g;

const makeWellFormed = (text: string): string => text.replace(LONE_SURROGATE, '\uFFFD');

const escapeUnicode = (character: string): string => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;

/**
 * A Go interpreted string literal. JSON's escapes are a subset of Go's; every invisible or direction-changing character
 * is escaped too, so the literal reads as it runs.
 */
export const formatGoString = (text: string): string => JSON.stringify(makeWellFormed(text)).replace(INVISIBLE, escapeUnicode);

/** Text for a `//` comment: one line, without control, bidi or byte order mark characters. */
export const formatGoComment = (text: string): string =>
  makeWellFormed(text).replace(LINE_BREAK, ' ').replace(COMMENT_INVISIBLE, '').trim();

/** A finite number as a Go literal or a validator tag parameter; negative zero is 0. */
export const formatGoNumber = (value: number): string => (Object.is(value, -0) ? '0' : String(value));

// An integer literal without fraction or exponent: Go reads it as an int, not a float64.
const INTEGER_LITERAL = /^-?\d+$/;

/** A float64 literal: `1` becomes `1.0`, so a threshold compares with a float64 value. */
export const formatGoFloat = (value: number): string => {
  const text = formatGoNumber(value);
  return INTEGER_LITERAL.test(text) ? `${text}.0` : text;
};

// Four hex digits after "\u", the escape ECMAScript writes and RE2 does not read.
const HEX4 = /^[0-9A-Fa-f]{4}$/;

/**
 * A translated pattern (ECMAScript syntax of the interoperable subset) as RE2 reads it: `\uXXXX` and every character
 * outside ASCII become `\x{\u2026}`, so the source stays ASCII and nothing invisible hides in it.
 */
export function convertGoPattern(pattern: string): string {
  let out = '';
  const characters = [...pattern];
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index]!;
    if (character === '\\') {
      const next = characters[index + 1] ?? '';
      const hex = characters.slice(index + 2, index + 6).join('');
      if (next === 'u' && HEX4.test(hex)) {
        out += `\\x{${hex.toUpperCase()}}`;
        index += 5;
        continue;
      }
      out += character + next;
      index += 1;
      continue;
    }
    const code = character.codePointAt(0)!;
    out += code > 0x7e ? `\\x{${code.toString(16).toUpperCase().padStart(4, '0')}}` : character;
  }
  return out;
}

// Printable ASCII without a backtick: a raw string holds it as written (a raw string drops carriage returns).
const RAW_STRING_SAFE = /^[\x20-\x5F\x61-\x7E]*$/;

/**
 * A Go string literal of the pattern for `regexp.MustCompile`; the pattern has passed `findPatternIssue`. A raw string
 * where it can be one, so `\.` stays `\.` (staticcheck S1007); an interpreted one otherwise.
 */
export function formatGoRegex(pattern: string): string {
  const converted = convertGoPattern(pattern);
  return RAW_STRING_SAFE.test(converted) ? `\`${converted}\`` : formatGoString(converted);
}
