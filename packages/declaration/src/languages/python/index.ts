import { buildIdentifierName, pickFreeName } from '../../core/name-case.js';
import type { LanguageProfile } from '../../core/profile.js';
import { formatEnumComment, type EnumDefinition } from '../../core/enum.js';
import { PYTHON_BUILTINS } from './builtin.js';
import { PYDANTIC_MODEL_NAMES, PYTHON_ANNOTATION_BUILTINS, PYTHON_BUILTIN_NAMES, PYTHON_IMPORTED_TYPE_NAMES, PYTHON_RESERVED_WORDS } from './reserved.js';
import { PYTHON_VOCABULARY } from './vocabulary.js';

export { PYTHON_BUILTINS } from './builtin.js';
export { PYTHON_VOCABULARY } from './vocabulary.js';
export { PYTHON_ANNOTATION_BUILTINS, PYTHON_BUILTIN_NAMES, PYTHON_IMPORTED_TYPE_NAMES, PYTHON_RESERVED_WORDS } from './reserved.js';
export { formatPythonImports, PYTHON_LINE_LENGTH, wrapPythonCall } from './format.js';
export { formatPythonDocstring, formatPythonString } from './literal.js';
import { formatPythonDocstring, formatPythonString } from './literal.js';
export { mergePythonRequirements } from './requirements.js';

export const PYTHON_LANGUAGE = 'python';

// Every character an identifier cannot hold: anything but ASCII letters, digits and `_`.
const NON_IDENTIFIER = /[^A-Za-z0-9_]/g;

/** `last login` -> `last_login`, `2fa` -> `_2fa`: an enum member needs an identifier, its value keeps the text. */
function buildMemberName(name: string): string {
  const safe = name.replace(NON_IDENTIFIER, '_');
  // A leading digit cannot start an identifier.
  const leading = /^[0-9]/.test(safe) ? `_${safe}` : safe;
  return PYTHON_RESERVED_WORDS.has(leading) ? `${leading}_` : leading;
}

// An ASCII Python identifier: a letter or `_`, then letters, digits and `_`.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The underscores a name starts with, and the rest when it starts with a letter.
const LEADING_UNDERSCORES = /^(_+)([A-Za-z].*)?/;

/** `_id` -> `id_`, `__v` -> `v__`: pydantic takes a name with a leading underscore for a private attribute and drops its value in silence. */
const renamePrivate = (name: string): string | undefined => {
  const match = LEADING_UNDERSCORES.exec(name);
  if (match === null) return undefined;
  return match[2] === undefined ? `field${name}` : `${match[2]}${match[1]}`;
};

/** `order-id` -> `order_id`: no name of Python, so the class would not even load. */
const renameInvalid = (name: string): string | undefined => {
  if (IDENTIFIER.test(name)) return undefined;
  const member = buildMemberName(name);
  return renamePrivate(member) ?? member;
};

const escapeReserved = (name: string): string => (PYTHON_RESERVED_WORDS.has(name) ? `${name}_` : name);

// A declared name may not shadow a builtin either; a parameter may, it is local to its function.
const SHADOWING: ReadonlySet<string> = new Set([...PYTHON_RESERVED_WORDS, ...PYTHON_BUILTIN_NAMES]);
const escapeTypeName = (name: string): string => (PYTHON_ANNOTATION_BUILTINS.has(name) ? `${name}_` : escapeReserved(name));

// PEP 8: functions, methods, variables and modules are lower-case words joined by `_`.
const joinSnake = (words: string[]): string => words.map((word) => word.toLowerCase()).join('_');

// PEP 8 CapWords keeps an acronym upper-case (HTTPServerError); only a CONSTANT_CASE name is lowered first.
const joinCapWords = (words: string[]): string => {
  const constant = words.length > 1 && words.every((word) => word === word.toUpperCase());
  return words.map((word) => (constant ? word.toLowerCase() : word)).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
};

const buildSnakeName = (name: string, prefix?: string): string => buildIdentifierName(name, joinSnake, SHADOWING, prefix);

const buildKeywordSafeName = (name: string, prefix?: string): string => buildIdentifierName(name, joinSnake, PYTHON_RESERVED_WORDS, prefix);

const buildClassName = (name: string, prefix?: string): string => buildIdentifierName(name, joinCapWords, SHADOWING, prefix);

// PEP 8 constants: upper-case words joined by `_`, the form an Enum member takes.
const joinConstant = (words: string[]): string => words.map((word) => word.toUpperCase()).join('_');

/** `class OrderStatus(str, Enum)` with `PAID = "PAID"`; a number enum is an `IntEnum`. */
function renderEnum(definition: EnumDefinition): string {
  const base = definition.kind === 'number' ? 'IntEnum' : 'Enum';
  const lines = [`from enum import ${base}`, '', '', `class ${buildClassName(definition.name, 'Enum')}(${definition.kind === 'number' ? base : `str, ${base}`}):`];
  const comment = formatEnumComment(definition.description);
  if (comment) lines.push(formatPythonDocstring(comment, '    '), '');
  const taken = new Set<string>();
  for (const member of definition.members) {
    const memberComment = formatEnumComment(member.description);
    if (memberComment) lines.push(`    # ${memberComment}`);
    const name = buildIdentifierName(member.name, joinConstant, PYTHON_RESERVED_WORDS, 'VALUE');
    const key = pickFreeName(name, taken, (count) => `${name}_${count}`);
    const value = typeof member.value === 'number' ? String(member.value) : formatPythonString(member.value);
    lines.push(`    ${key} = ${value}`);
  }
  if (definition.members.length === 0) lines.push('    pass');
  return lines.join('\n');
}

// A bare date is its own type in every Python style, as a UUID is: `datetime.date`, which pydantic parses from ISO 8601.
const PYTHON_CONSTRAINTS = {
  'format:date': { [PYTHON_LANGUAGE]: { type: 'date', imports: ['from datetime import date'] } },
};

// Provisional, like the TypeScript one: the framework belongs to the service.
export const PYTHON_FRAMEWORK = 'fastapi';

export const PYTHON: LanguageProfile = {
  id: PYTHON_LANGUAGE,
  label: 'Python',
  vocabulary: PYTHON_VOCABULARY,
  builtins: PYTHON_BUILTINS,
  reservedWords: PYTHON_RESERVED_WORDS,
  // PEP 8: "append a single trailing underscore rather than use an abbreviation or spelling
  // corruption. Thus `class_` is better than `clss`." A name that is no identifier at all cannot
  // be quoted into existence here — that is a validation error upstream.
  propertyName: escapeReserved,
  memberName: buildMemberName,
  // A valid identifier stays as typed, so the spec-importer reads the same name back; only a
  // keyword or a builtin type an annotation names would break, so only those get the `_`.
  typeName: (name) => (IDENTIFIER.test(name) ? escapeTypeName(name) : buildClassName(name)),
  className: buildClassName,
  functionName: buildSnakeName,
  // A method named `list` shadows the builtin for every later annotation in its class body.
  methodName: buildSnakeName,
  variableName: buildSnakeName,
  parameterName: buildKeywordSafeName,
  // A file named after a builtin shadows nothing; only a bare import of it would.
  moduleName: buildKeywordSafeName,
  // Every data type of a service lands in one schemas.py, so the class name alone decides.
  buildTypeKey: (name) => (IDENTIFIER.test(name) ? escapeTypeName(name) : buildClassName(name)),
  uniqueName: (name, taken) => pickFreeName(name, taken, (count) => `${name}_${count}`),
  arrayTemplate: 'list[{type}]',
  annotationLine: '@{name}',
  annotationCallLine: '@{name}({argument})',
  annotationImportLine: 'from {module} import {names}',
  // A JSON string is a valid Python string literal; the pattern carries no line break.
  regexLiteral: (pattern) => JSON.stringify(pattern),
  stringLiteral: formatPythonString,
  renderEnum,
  // A field `str: str | None = None` binds `str` to None for every later annotation in the class.
  // Only pydantic models have an alias, so what a model keeps for itself belongs here too.
  renameShadowingProperty: (name) =>
    PYTHON_ANNOTATION_BUILTINS.has(name) || PYTHON_IMPORTED_TYPE_NAMES.has(name) || PYDANTIC_MODEL_NAMES.has(name) ? `${name}_` : (renamePrivate(name) ?? renameInvalid(name)),
  renameProperty: (name) => (PYTHON_RESERVED_WORDS.has(name) ? `${name}_` : undefined),
  constraintMappings: PYTHON_CONSTRAINTS,
  indent: '    ',
  target: (...strategies) => ({
    language: PYTHON_LANGUAGE,
    framework: PYTHON_FRAMEWORK,
    strategies: [...strategies],
  }),
};
