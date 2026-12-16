/** How a member name is written: `constant` LAST_LOGIN, `pascal` LastLogin, `snake` last_login. */
export type NameCase = 'constant' | 'pascal' | 'snake';

export const NAME_CASES: readonly NameCase[] = ['constant', 'pascal', 'snake'];

// A lower-case letter or digit followed by an upper-case one marks a word start: "lastLogin" -> "last Login".
const CAMEL_BOUNDARY = /([a-z0-9])([A-Z])/g;
// Spaces, dashes, underscores and dots separate words; runs of them count once.
const SEPARATORS = /[\s\-_.]+/;

export const splitWords = (name: string): string[] =>
  name.replace(CAMEL_BOUNDARY, '$1 $2').split(SEPARATORS).filter((word) => word !== '');

export const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** The name in the given case; without one, or without any word in it, the name stays as typed. */
export function applyCase(name: string, nameCase?: NameCase): string {
  const words = splitWords(name);
  if (nameCase === undefined || words.length === 0) return name;
  if (nameCase === 'constant') return words.map((word) => word.toUpperCase()).join('_');
  if (nameCase === 'snake') return words.map((word) => word.toLowerCase()).join('_');
  return words.map(capitalize).join('');
}

// Combining marks, which NFD splits off a letter: "é" -> "e" plus U+0301.
const COMBINING_MARKS = /[\u0300-\u036f]/g;
// An upper-case run before a capitalised word marks a word start: "HTTPServer" -> "HTTP Server".
const ACRONYM_BOUNDARY = /([A-Z]+)([A-Z][a-z])/g;
// Every run of characters outside ASCII letters and digits separates two words.
const NON_ALPHANUMERIC = /[^A-Za-z0-9]+/;
// A name that starts with a digit; no language the SDK renders accepts that as an identifier.
const LEADING_DIGIT = /^[0-9]/;

/** The words of a name for a code identifier: ASCII only, case kept. `HTTPServer` -> HTTP, Server. */
export const splitIdentifierWords = (name: string): string[] =>
  name
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(CAMEL_BOUNDARY, '$1 $2')
    .replace(ACRONYM_BOUNDARY, '$1 $2')
    .split(NON_ALPHANUMERIC)
    .filter((word) => word !== '');

/**
 * The words of `name`, joined. A result that is empty or starts with a digit gets `prefix` as its
 * first word, or a leading `_` without one. A reserved word gets PEP 8's trailing `_`.
 */
export function buildIdentifierName(
  name: string,
  join: (words: string[]) => string,
  reserved: ReadonlySet<string>,
  prefix?: string,
): string {
  const words = splitIdentifierWords(name);
  const joined = join(words);
  const safe = joined !== '' && !LEADING_DIGIT.test(joined) ? joined : prefix === undefined ? `_${joined}` : join([prefix, ...words]);
  return reserved.has(safe) ? `${safe}_` : safe;
}

/** `name` while `taken` lacks it, else the first free `numbered(2)`, `numbered(3)`, ...; the result joins `taken`. */
export function pickFreeName(name: string, taken: Set<string>, numbered: (count: number) => string): string {
  let free = name;
  for (let count = 2; taken.has(free); count += 1) free = numbered(count);
  taken.add(free);
  return free;
}
