import { buildIdentifierName, capitalize, pickFreeName, splitIdentifierWords } from '../../core/name-case.js';
import type { LanguageProfile } from '../../core/profile.js';
import { formatEnumComment, type EnumDefinition } from '../../core/enum.js';
import { TYPESCRIPT_BUILTINS } from './builtin.js';
import { formatTypescriptRegex } from './regex.js';
import { TYPESCRIPT_RESERVED_WORDS } from './reserved.js';
import { TYPESCRIPT_VOCABULARY } from './vocabulary.js';

export { TYPESCRIPT_VOCABULARY } from './vocabulary.js';
export { TYPESCRIPT_BUILTINS } from './builtin.js';
export { TYPESCRIPT_RESERVED_WORDS } from './reserved.js';
export { formatTypescriptRegex } from './regex.js';

export const TYPESCRIPT_LANGUAGE = 'typescript';

// The one template this SDK renders for today; the framework and the ORM are the service's, and
// only sit here until targets come from `targetOf()`.
export const TEMPLATE_FRAMEWORK = 'nestjs';
export const TEMPLATE_ORM = 'prisma';

const isIdentifier = (name: string): boolean => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name);

// Abbreviations count as words: `loadHttpUrl`, not `loadHTTPURL`.
const joinPascal = (words: string[]): string => words.map(capitalize).join('');
const joinCamel = (words: string[]): string => words.map((word, index) => (index === 0 ? word.toLowerCase() : capitalize(word))).join('');

// `constructor` as a method name declares a second constructor (TS2392).
const METHOD_RESERVED: ReadonlySet<string> = new Set(['constructor']);

// A class cannot redeclare what every object already has, such as `constructor` (TS18006), and class-transformer leaves it out.
const isBuiltInProperty = (name: string): boolean => name in Object.prototype || name === 'prototype';

const buildCamelName = (name: string, prefix?: string): string => buildIdentifierName(name, joinCamel, TYPESCRIPT_RESERVED_WORDS, prefix);

// A file name may start with a digit; only an empty one takes the prefix.
const buildFileName = (name: string, prefix?: string): string =>
  splitIdentifierWords(name).map((word) => word.toLowerCase()).join('-') || (prefix ?? '_');

const escapeComment = (text: string): string => text.replaceAll('*/', '*\\/');

const stringLiteral = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** `export enum OrderStatus { Paid = 'PAID' }`: members in PascalCase from their name, the stored value as written. */
function renderEnum(definition: EnumDefinition): string {
  const taken = new Set<string>();
  const lines: string[] = [];
  const comment = formatEnumComment(definition.description);
  if (comment) lines.push(`/** ${escapeComment(comment)} */`);
  lines.push(`export enum ${buildIdentifierName(definition.name, joinPascal, TYPESCRIPT_RESERVED_WORDS, 'Enum')} {`);
  for (const member of definition.members) {
    const memberComment = formatEnumComment(member.description);
    if (memberComment) lines.push(`  /** ${escapeComment(memberComment)} */`);
    const base = buildIdentifierName(member.name, joinPascal, TYPESCRIPT_RESERVED_WORDS, 'Value');
    const key = pickFreeName(base, taken, (count) => `${base}${count}`);
    const value = typeof member.value === 'number' ? String(member.value) : stringLiteral(member.value);
    lines.push(`  ${key} = ${value},`);
  }
  lines.push('}');
  return lines.join('\n');
}

export const TYPESCRIPT: LanguageProfile = {
  id: TYPESCRIPT_LANGUAGE,
  label: 'TypeScript',
  vocabulary: TYPESCRIPT_VOCABULARY,
  builtins: TYPESCRIPT_BUILTINS,
  reservedWords: TYPESCRIPT_RESERVED_WORDS,
  // A property may be written bare only if it is a valid identifier; otherwise it has to be a
  // quoted string-literal property name (e.g. 'x-id'). Keywords need no escape here — measured:
  // `interface A { class: string }` compiles.
  propertyName: (name) =>
    isIdentifier(name) ? name : `'${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
  renameProperty: (name) => (isBuiltInProperty(name) ? `${name}_` : undefined),
  // But `interface class {}` does not (TS2427). No TypeScript convention exists for the escape,
  // so it follows PEP 8's: one trailing underscore.
  typeName: (name) => (TYPESCRIPT_RESERVED_WORDS.has(name) ? `${name}_` : name),
  className: (name, prefix) => buildIdentifierName(name, joinPascal, TYPESCRIPT_RESERVED_WORDS, prefix),
  functionName: buildCamelName,
  // A class member may be a keyword: `class A { delete() {} }` compiles.
  methodName: (name, prefix) => buildIdentifierName(name, joinCamel, METHOD_RESERVED, prefix),
  variableName: buildCamelName,
  parameterName: buildCamelName,
  moduleName: buildFileName,
  // The generator writes each type to `<kebab-name>.dto.ts` as a PascalCase class: both depend only on the words.
  buildTypeKey: (name) => buildFileName(name),
  uniqueName: (name, taken) => pickFreeName(name, taken, (count) => `${name}${count}`),
  arrayTemplate: '{type}[]',
  annotationLine: '@{name}()',
  annotationCallLine: '@{name}({argument})',
  annotationImportLine: "import { {names} } from '{module}';",
  regexLiteral: formatTypescriptRegex,
  stringLiteral,
  renderEnum,
  // Each validation library brings its own, in its plugin manifest.
  constraintMappings: {},
  indent: '  ',
  target: (...strategies) => ({
    language: TYPESCRIPT_LANGUAGE,
    framework: TEMPLATE_FRAMEWORK,
    strategies: [TEMPLATE_ORM, ...strategies],
  }),
};
