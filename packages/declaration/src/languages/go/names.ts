import { buildIdentifierName, pickFreeName } from '../../core/name-case.js';
import { GO_FILE_SUFFIXES, GO_INITIALISMS, GO_RESERVED_WORDS } from './reserved.js';

const NOTHING: ReadonlySet<string> = new Set();

/** One word of an exported name: an initialism in capitals, a CONSTANT word capitalised, any other word with its first letter up. */
const formatWord = (word: string): string => {
  const upper = word.toUpperCase();
  if (GO_INITIALISMS.has(upper)) return upper;
  if (word === upper && word.length > 1) return upper.charAt(0) + word.slice(1).toLowerCase();
  return word.charAt(0).toUpperCase() + word.slice(1);
};

const joinExported = (words: string[]): string => words.map(formatWord).join('');

// An unexported name starts lower-case, an initialism included: `id`, `urlPath`, `userID`.
const joinUnexported = (words: string[]): string =>
  words.map((word, index) => (index === 0 ? formatWord(word).toLowerCase() : formatWord(word))).join('');

// Go file names are lower-case words joined by `_`, as `order_line.go`.
const joinFile = (words: string[]): string => words.map((word) => word.toLowerCase()).join('_');

/** An exported identifier, which no keyword or predeclared name can be: `user_id` -> `UserID`, `2fa` -> `Field2fa`. */
export const buildGoExportedName = (name: string, prefix: string): string => buildIdentifierName(name, joinExported, NOTHING, prefix);

/** An unexported identifier; a keyword or predeclared name gets a trailing `_`, as `type_`. */
export const buildGoUnexportedName = (name: string, prefix?: string): string =>
  buildIdentifierName(name, joinUnexported, GO_RESERVED_WORDS, prefix ?? 'value');

/**
 * A file name without `.go`. It never starts with `_` (go build skips such a file) and never ends in a part go build
 * reads as a constraint (`_test`, `_linux`, `_arm64`): those get a trailing `_`.
 */
export function buildGoFileName(name: string, prefix?: string): string {
  const joined = buildIdentifierName(name, joinFile, NOTHING, prefix ?? 'file');
  return GO_FILE_SUFFIXES.has(joined.split('_').at(-1)!) && joined.includes('_') ? `${joined}_` : joined;
}

/** `name` while `taken` lacks it, else Go's numbered form `name2`, `name3`; the result joins `taken`. */
export const pickGoName = (name: string, taken: Set<string>): string => pickFreeName(name, taken, (count) => `${name}${count}`);
