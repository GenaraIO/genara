import { selectorChain, type Target } from '../../spec.js';
import { BROKEN_PATTERN_CODES, findPatternIssue, translatePattern, type PatternIssue } from './pattern.js';
import type { DataTypeDefinition } from './vocabulary.js';

// Field constraints are the spec's, not a library's: the keywords below are JSON Schema's, every
// validator plugin maps them under its own selector. A constraint the chosen style cannot render
// stays in the spec and is reported, so switching libraries back and forth loses nothing.

export const CONSTRAINT_FORMATS = ['email', 'uuid', 'url', 'date-time', 'date', 'time', 'ipv4', 'ipv6', 'hostname'] as const;
export type ConstraintFormat = (typeof CONSTRAINT_FORMATS)[number];

/** Mirrors `Field.constraints` in project-specification-ts; this subpath carries no zod. */
export type FieldConstraints = {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  startsWith?: string;
  endsWith?: string;
  includes?: string;
  format?: ConstraintFormat;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
};

export type ConstraintName = keyof FieldConstraints;

/** What a constraint checks: the text of a value, its number, or the list around the values. */
export type ConstraintTarget = 'text' | 'number' | 'array';

/** What a single value is, for its constraints: text, a number, or a point in time (DATE). */
export type ConstraintValueTarget = 'text' | 'number' | 'temporal';

/** The formats a DATE field may carry: `date` drops the time of day. */
export const TEMPORAL_FORMATS: readonly ConstraintFormat[] = ['date'];

type ConstraintValue = 'count' | 'number' | 'positive' | 'regex' | 'text' | 'format' | 'flag';

export type ConstraintDefinition = {
  target: ConstraintTarget;
  value: ConstraintValue;
  label: string;
};

/** In render order; a style emits its checks in this order too. */
export const CONSTRAINTS: Readonly<Record<ConstraintName, ConstraintDefinition>> = {
  format: { target: 'text', value: 'format', label: 'Format' },
  minLength: { target: 'text', value: 'count', label: 'Min length' },
  maxLength: { target: 'text', value: 'count', label: 'Max length' },
  pattern: { target: 'text', value: 'regex', label: 'Pattern' },
  startsWith: { target: 'text', value: 'text', label: 'Starts with' },
  endsWith: { target: 'text', value: 'text', label: 'Ends with' },
  includes: { target: 'text', value: 'text', label: 'Contains' },
  minimum: { target: 'number', value: 'number', label: 'Minimum' },
  maximum: { target: 'number', value: 'number', label: 'Maximum' },
  exclusiveMinimum: { target: 'number', value: 'number', label: 'Greater than' },
  exclusiveMaximum: { target: 'number', value: 'number', label: 'Less than' },
  multipleOf: { target: 'number', value: 'positive', label: 'Multiple of' },
  minItems: { target: 'array', value: 'count', label: 'Min items' },
  maxItems: { target: 'array', value: 'count', label: 'Max items' },
  uniqueItems: { target: 'array', value: 'flag', label: 'Unique items' },
};

export const CONSTRAINT_NAMES = Object.keys(CONSTRAINTS) as ConstraintName[];

/**
 * How one selector renders one constraint. `{value}` is the constraint's value as a literal of the
 * target language; for a text check `{regex}` is the same check as a regex literal. A chain style gives `check` (collected into the declaration's
 * `constraintTemplate`), an annotation style gives `annotation` plus its arguments, and `type`
 * replaces the type expression outright (e.g. `z.email()`).
 */
export type ConstraintMapping = {
  check?: string;
  type?: string;
  annotation?: string;
  /** Arguments of the annotation; absent means none. */
  annotationArgs?: string;
  /** Arguments when the annotation checks every item of an array field; absent = it cannot. */
  eachAnnotationArgs?: string;
  imports?: string[];
};

/**
 * Keyed by constraint, then by selector. A `format` is keyed per value (`format:email`), because
 * each format is its own builder or decorator in every library.
 */
export type ConstraintMappings = Record<string, Record<string, ConstraintMapping>>;

export const buildConstraintKey = (name: ConstraintName, constraints: FieldConstraints): string =>
  name === 'format' ? `format:${constraints.format}` : name;

/** Why a stored constraint does not reach the generated code. */
export type SkipReason =
  /** The chosen style has no mapping for it — switch back and it renders again. */
  | 'unsupported'
  /** It does not fit the field: a text constraint on a number, an item count on a single value. */
  | 'inapplicable'
  /** The stored value cannot be rendered, e.g. a pattern that does not compile. */
  | 'invalid';

/** A pattern outside the interoperable subset is `unsupported` and carries its `pattern` issue. */
export type SkippedConstraint = { name: ConstraintName; reason: SkipReason; pattern?: PatternIssue };

export type ConstraintAnnotation = { name: string; argument: string };

export type ResolvedConstraints = {
  /** Replaces the item's type expression before any check is applied. */
  itemType?: string;
  /** Checks on each value, applied before the array template. */
  itemChecks: string[];
  /** Checks on the list, applied after the array template. */
  listChecks: string[];
  annotations: ConstraintAnnotation[];
  imports: string[];
  skipped: SkippedConstraint[];
};

/** Merges contributed tables over a base one; two owners of the same selector is an error. */
export function buildConstraintMappings(
  base: ConstraintMappings,
  contributed: readonly ConstraintMappings[] = [],
): ConstraintMappings {
  const merged: ConstraintMappings = {};
  for (const [key, bySelector] of Object.entries(base)) merged[key] = { ...bySelector };

  for (const table of contributed) {
    for (const [key, bySelector] of Object.entries(table)) {
      const entry = (merged[key] ??= {});
      for (const [selector, mapping] of Object.entries(bySelector)) {
        if (entry[selector]) {
          throw new Error(`Constraint "${key}" already has a mapping for "${selector}"`);
        }
        entry[selector] = mapping;
      }
    }
  }

  return merged;
}

/**
 * What a field of this type can be constrained by, besides the array constraints. Follows `base`
 * to the core type. BIGINT takes no number constraints: its bounds would have to be bigint
 * literals, and class-validator's Min/Max reject a bigint value outright.
 */
export function resolveConstraintTarget(
  vocabulary: Map<string, DataTypeDefinition>,
  typeId: string,
): ConstraintValueTarget | undefined {
  let definition = vocabulary.get(typeId) ?? vocabulary.get(typeId.toUpperCase());
  const seen = new Set<string>();

  while (definition?.base && !seen.has(definition.id)) {
    seen.add(definition.id);
    const base = vocabulary.get(definition.base);
    if (!base) break;
    definition = base;
  }

  if (!definition) return undefined;
  if (definition.semantics === 'text') return 'text';
  if (definition.id === 'BIGINT') return undefined;
  if (definition.semantics === 'number' || definition.semantics === 'integer') return 'number';
  if (definition.semantics === 'temporal') return 'temporal';
  return undefined;
}

/** Which constraints a field can carry at all: its value's kind, plus the list ones on an array. A DATE takes only `format`. */
export function filterApplicableConstraints(
  valueTarget: ConstraintValueTarget | undefined,
  isArray: boolean,
): ConstraintName[] {
  return CONSTRAINT_NAMES.filter((name) => {
    const { target } = CONSTRAINTS[name];
    if (target === 'array') return isArray;
    return valueTarget === 'temporal' ? name === 'format' : target === valueTarget;
  });
}

/** The formats a field of this kind may carry: every one on text, `date` on a DATE, none otherwise. */
export const filterApplicableFormats = (valueTarget: ConstraintValueTarget | undefined): readonly ConstraintFormat[] =>
  valueTarget === 'text' ? CONSTRAINT_FORMATS : valueTarget === 'temporal' ? TEMPORAL_FORMATS : [];

/**
 * The type a field renders as. A DATE with `format: "date"` is a date without a time of day, and every
 * library writes that as the text format: TypeScript `string` with an ISO date check, Python `date`.
 */
export function resolveRenderedTypeId(
  vocabulary: Map<string, DataTypeDefinition>,
  typeId: string,
  constraints: FieldConstraints | undefined,
): string {
  const isDateOnly = constraints?.format === 'date' && resolveConstraintTarget(vocabulary, typeId) === 'temporal';
  return isDateOnly && vocabulary.has('STRING') ? 'STRING' : typeId;
}

// Matches U+000A, U+000D, U+2028 and U+2029: each ends a line, and with it a literal, in both languages.
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;
// Matches half of a surrogate pair standing alone; no engine but JavaScript's takes one.
const LONE_SURROGATE = /\p{Cs}/u;

/** Returns the reason a stored pattern cannot be rendered alike in every language, or undefined when it can. */
export const findPatternProblem = (pattern: string): string | undefined => findPatternIssue(pattern)?.message;

function isValidValue(name: ConstraintName, value: unknown): boolean {
  switch (CONSTRAINTS[name].value) {
    case 'count':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'positive':
      return typeof value === 'number' && Number.isFinite(value) && value > 0;
    case 'regex':
      return typeof value === 'string';
    case 'text':
      return typeof value === 'string' && findTextCheckProblem(value) === undefined;
    case 'format':
      return typeof value === 'string' && (CONSTRAINT_FORMATS as readonly string[]).includes(value);
    case 'flag':
      return value === true;
  }
}

export const TEXT_CHECK_MAX_LENGTH = 200;

/** Returns the reason a stored starts-with, ends-with or contains text cannot be rendered. */
export function findTextCheckProblem(text: string): string | undefined {
  if (text.length === 0) return 'text is empty';
  if (text.length > TEXT_CHECK_MAX_LENGTH) return `text is longer than ${TEXT_CHECK_MAX_LENGTH} characters`;
  if (LINE_TERMINATOR.test(text)) return 'text contains a line break';
  if (LONE_SURROGATE.test(text)) return 'text contains a lone surrogate';
  return undefined;
}

// Matches every character with a meaning in a regex, so the text is matched literally.
const REGEX_SYNTAX = /[.*+?^${}()|[\]\\]/g;

/** A text check as a pattern, for a library that has no builder for it: `^ord_`, `\.pdf$`. */
export function buildTextCheckPattern(name: ConstraintName, text: string): string {
  const escaped = text.replace(REGEX_SYNTAX, '\\$&');
  if (name === 'startsWith') return `^${escaped}`;
  if (name === 'endsWith') return `${escaped}$`;
  return escaped;
}

/** How the target language writes a constraint's value. */
export type ConstraintLiterals = {
  /** A regular expression literal of a pattern from `translatePattern`. */
  regexLiteral: (pattern: string) => string;
  /** A string literal; the text has already passed `findTextCheckProblem`. */
  stringLiteral: (text: string) => string;
};

function formatLiteral(name: ConstraintName, value: unknown, literals: ConstraintLiterals): string {
  switch (CONSTRAINTS[name].value) {
    case 'count':
    case 'number':
    case 'positive':
      return String(value);
    case 'regex':
      return literals.regexLiteral(translatePattern(value as string));
    case 'text':
      return literals.stringLiteral(value as string);
    default:
      return '';
  }
}

const formatRegexLiteral = (name: ConstraintName, value: unknown, literals: ConstraintLiterals): string =>
  CONSTRAINTS[name].value === 'text' ? literals.regexLiteral(translatePattern(buildTextCheckPattern(name, value as string))) : '';

// Matches the placeholders `{value}` and `{regex}`; one pass, so a value that spells one stays as typed.
const PLACEHOLDER = /\{(value|regex)\}/g;

const fillValue = (template: string, value: string, regex: string): string =>
  template.replace(PLACEHOLDER, (_, name: string) => (name === 'value' ? value : regex));

function pickMapping(
  mappings: ConstraintMappings,
  key: string,
  target: Target,
): ConstraintMapping | undefined {
  const bySelector = mappings[key];
  if (!bySelector) return undefined;
  for (const selector of selectorChain(target)) {
    if (bySelector[selector]) return bySelector[selector];
  }
  return undefined;
}

/**
 * Turns a field's stored constraints into what the chosen style renders. Never throws for a
 * constraint it cannot render: that one lands in `skipped`, the rest still render.
 */
export function resolveConstraints(input: {
  constraints: FieldConstraints | undefined;
  mappings: ConstraintMappings;
  target: Target;
  valueTarget: ConstraintValueTarget | undefined;
  isArray: boolean;
  literals: ConstraintLiterals;
  /** Whether the declaration collects checks at all (it has a `constraintTemplate`). */
  acceptsChecks: boolean;
}): ResolvedConstraints | undefined {
  const { constraints } = input;
  if (!constraints) return undefined;

  const resolved: ResolvedConstraints = {
    itemChecks: [],
    listChecks: [],
    annotations: [],
    imports: [],
    skipped: [],
  };
  const applicable = new Set(filterApplicableConstraints(input.valueTarget, input.isArray));

  for (const name of CONSTRAINT_NAMES) {
    const value = constraints[name];
    if (value === undefined || value === false) continue;

    if (!applicable.has(name)) {
      resolved.skipped.push({ name, reason: 'inapplicable' });
      continue;
    }
    if (!isValidValue(name, value)) {
      resolved.skipped.push({ name, reason: 'invalid' });
      continue;
    }
    if (name === 'format' && !filterApplicableFormats(input.valueTarget).includes(value as ConstraintFormat)) {
      resolved.skipped.push({ name, reason: 'inapplicable' });
      continue;
    }
    // A date-only DATE renders through `resolveRenderedTypeId`; a caller that skips it cannot render the format.
    if (input.valueTarget === 'temporal') {
      resolved.skipped.push({ name, reason: 'unsupported' });
      continue;
    }
    const pattern = name === 'pattern' ? findPatternIssue(value as string) : undefined;
    if (pattern) {
      resolved.skipped.push({ name, reason: BROKEN_PATTERN_CODES.has(pattern.code) ? 'invalid' : 'unsupported', pattern });
      continue;
    }

    const mapping = pickMapping(input.mappings, buildConstraintKey(name, constraints), input.target);
    const literal = formatLiteral(name, value, input.literals);
    const regex = formatRegexLiteral(name, value, input.literals);
    const perItem = CONSTRAINTS[name].target !== 'array' && input.isArray;
    let rendered = false;

    if (mapping?.type) {
      resolved.itemType = fillValue(mapping.type, literal, regex);
      rendered = true;
    }

    if (mapping?.check && input.acceptsChecks) {
      (perItem ? resolved.itemChecks : resolved.listChecks).push(fillValue(mapping.check, literal, regex));
      rendered = true;
    } else if (mapping?.annotation) {
      const args = perItem ? mapping.eachAnnotationArgs : (mapping.annotationArgs ?? '');
      if (args !== undefined) {
        resolved.annotations.push({ name: mapping.annotation, argument: fillValue(args, literal, regex) });
        rendered = true;
      }
    }

    if (!rendered) {
      resolved.skipped.push({ name, reason: 'unsupported' });
      continue;
    }
    for (const statement of mapping?.imports ?? []) {
      if (!resolved.imports.includes(statement)) resolved.imports.push(statement);
    }
  }

  return resolved;
}
