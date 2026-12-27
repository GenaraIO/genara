// Java keywords and literals (JLS 25, §3.9 and §3.10.3): none of them may name a class, method, field or parameter.
const RESERVED = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default',
  'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements', 'import',
  'instanceof', 'int', 'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public', 'return',
  'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try',
  'void', 'volatile', 'while', 'true', 'false', 'null', '_', 'var', 'yield', 'record', 'sealed', 'permits', 'when',
]);

// Runs of ASCII letters and digits; everything else (spaces, dashes, underscores, quotes) only separates words.
const WORD = /[A-Za-z0-9]+/g;
// A lower-case letter or digit followed by a capital marks where the next camelCase word starts.
const CAMEL_BREAK = /([a-z0-9])([A-Z])/g;

const splitWords = (name: string): string[] => (name.replace(CAMEL_BREAK, '$1 $2').match(WORD) ?? []).map((word) => word.toLowerCase());
const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

// A name that starts with a digit, which no Java identifier or shell variable may.
const STARTS_WITH_DIGIT = /^[0-9]/;

/** A legal identifier: never empty, never starting with a digit, never a keyword. */
function guard(identifier: string, fallback: string): string {
  const named = identifier === '' ? fallback : STARTS_WITH_DIGIT.test(identifier) ? `${fallback}${capitalize(identifier)}` : identifier;
  return RESERVED.has(named) ? `${named}_` : named;
}

export const buildTypeName = (name: string): string => guard(splitWords(name).map(capitalize).join(''), 'Type');

export const buildMemberName = (name: string, fallback = 'value'): string => {
  const words = splitWords(name);
  return guard(words.map((word, index) => (index === 0 ? word : capitalize(word))).join(''), fallback);
};

// Methods every object has: no component of a record may have the name of one (JLS 8.10.1).
const RESERVED_COMPONENTS = new Set(['clone', 'finalize', 'getClass', 'hashCode', 'notify', 'notifyAll', 'toString', 'wait']);

export const buildComponentName = (name: string, fallback?: string): string => {
  const member = buildMemberName(name, fallback);
  return RESERVED_COMPONENTS.has(member) ? `${member}_` : member;
};

/** One package segment: lower-case letters and digits only. */
export const buildPackageSegment = (name: string): string => guard(splitWords(name).join(''), 'service');

/** A folder or artifact name: lower-case words joined by dashes. */
export const buildKebabName = (name: string): string => splitWords(name).join('-') || 'service';

/**
 * Text inside a Java string literal. Every backslash is doubled first: javac turns \uXXXX into its character
 * before it reads the source, so a single "\u0022" would end the string (JLS §3.3).
 */
export const formatStringLiteral = (text: string): string =>
  `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\r', '\\r').replaceAll('\n', '\\n')}"`;

// A line break, Windows, Unix or a lone carriage return (a line terminator in Java too): a Javadoc line stays one line.
const LINE_BREAK = /\r\n|\r|\n/g;

/** Text inside a /** *\/ comment: "*\/" would close it, and \u000a would start a new line of code (JLS §3.3). */
export const formatCommentText = (text: string): string =>
  text.replaceAll('\\', '\\\\').replaceAll('*/', '*\\/').replace(LINE_BREAK, ' ');
