// A C0 or C1 control character other than tab and line feed, or a UTF-16 surrogate without its partner.
// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const UNPRINTABLE = /[\0-\x08\x0b-\x1f\x7f-\x9f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
// A UTF-16 surrogate without its partner.
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
// A carriage return, alone or before a line feed: one line break in a docstring.
const CARRIAGE_RETURN = /\r\n?/g;
// The whitespace a line starts with, line feeds aside.
const LEADING_WHITESPACE = /^[^\S\n]+/;

const NAMED_ESCAPES: Readonly<Record<string, string>> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** `\x00` below U+0100, else `\ud800`; lower-case hex, the form `ruff format` writes. */
const escapeCharacter = (character: string): string => {
  const code = character.charCodeAt(0);
  return code < 0x100 ? `\\x${code.toString(16).padStart(2, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
};

const escapeUnprintable = (text: string): string => text.replace(UNPRINTABLE, (character) => NAMED_ESCAPES[character] ?? escapeCharacter(character));

/**
 * `text` as a Python string literal `ruff format` keeps as it is: double quotes unless the text
 * holds more double than single quotes, a backslash and every control character escaped.
 */
export function formatPythonString(text: string): string {
  const doubles = text.split('"').length - 1;
  const singles = text.split("'").length - 1;
  const quote = doubles > singles ? "'" : '"';
  const body = escapeUnprintable(text.replaceAll('\\', '\\\\').replaceAll(quote, `\\${quote}`)).replaceAll('\n', '\\n').replaceAll('\t', '\\t');
  return `${quote}${body}${quote}`;
}

/** Leading tabs to the next multiple of eight columns and other leading whitespace to one space each, as ruff measures it. */
const expandIndentation = (line: string): string =>
  line.replace(LEADING_WHITESPACE, (run) => {
    let width = 0;
    for (const character of run) width = character === '\t' ? width + 8 - (width % 8) : width + 1;
    return ' '.repeat(width);
  });

const measureIndentation = (line: string): number => line.length - line.trimStart().length;

/**
 * `text` as a docstring at `indent`, laid out as `ruff format` leaves it: the first line right after
 * the quotes, continuation lines at `indent` with their own relative indentation, a multi-line one
 * closed on its own line. Backslashes and every `"` are escaped, so no quote in the text can close
 * it early; control characters other than tab and line feed are written as escapes, a lone surrogate as U+FFFD.
 */
export function formatPythonDocstring(text: string, indent: string): string {
  // CPython 3.13+ re-encodes a docstring at compile time and fails on a lone surrogate, even an escaped one.
  const escaped = escapeUnprintable(text.replace(LONE_SURROGATE, '\ufffd').replace(CARRIAGE_RETURN, '\n').replaceAll('\\', '\\\\').replaceAll('"', '\\"'));
  const lines = escaped.split('\n').map((line) => expandIndentation(line).trimEnd());
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start] === '') start += 1;
  while (end > start && lines[end - 1] === '') end -= 1;
  if (start === end) return `${indent}""" """`;

  const [first, ...rest] = lines.slice(start, end);
  if (rest.length === 0) return `${indent}"""${first!.trimStart()}"""`;
  const depth = Math.min(...rest.filter((line) => line !== '').map(measureIndentation));
  const body = rest.map((line) => (line === '' ? '' : `${indent}${line.slice(depth)}`));
  return [`${indent}"""${first!.trimStart()}`, ...body, `${indent}"""`].join('\n');
}
