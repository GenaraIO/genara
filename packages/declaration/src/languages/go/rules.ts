import { buildTextCheckPattern, type ConstraintFormat, type ConstraintMapping, type FieldConstraints } from '../../core/constraints.js';
import { translatePattern } from '../../core/pattern.js';
import { formatGoFloat, formatGoNumber, formatGoRegex, formatGoString } from './literal.js';

/** What a Go field holds, for its rules: decided by its Go type. */
export type GoValueKind = 'text' | 'integer' | 'float' | 'decimal' | 'bool' | 'temporal' | 'any' | 'struct' | 'opaque';

/** One field as a rule set sees it; `constraints` holds only what the style renders. */
export type GoRuleField = {
  goName: string;
  element: string;
  kind: GoValueKind;
  isList: boolean;
  /** Present and not null: required and not nullable in the spec. */
  required: boolean;
  constraints: FieldConstraints;
};

/** Shared Go code a framework writes once per package, named by the rules that call it. */
export type GoHelper = 'text-checks' | 'decimal-checks' | 'decimal-bound' | 'unique-items';

/**
 * What a rule set adds after the struct: `declares` names its package-level symbols, `structCheck` is the function a
 * framework registers with go-playground/validator.
 */
export type GoRuleCode = { blocks: string[]; imports: string[]; helpers: GoHelper[]; declares: string[]; structCheck?: string };

/** How one Go validation library renders the spec's constraints. */
export type GoRuleSet = {
  /** The rules run in a `Validate() error` method the handler calls, not in the bind. */
  validates: boolean;
  /** Field names the library declares on the struct itself, e.g. the `Validate` method. */
  reservedFields: readonly string[];
  /** The rules a struct tag carries, in order; empty when the library writes no tag. */
  buildTagRules: (field: GoRuleField) => string[];
  /** Code after the struct; `{TypeName}` stays a placeholder. */
  renderCode: (fields: readonly GoRuleField[]) => GoRuleCode;
};

export const GO_VALIDATOR_IMPORT = 'github.com/go-playground/validator/v10';
export const GO_OZZO_IMPORT = 'validation github.com/go-ozzo/ozzo-validation/v4';
export const GO_OZZO_IS_IMPORT = 'github.com/go-ozzo/ozzo-validation/v4/is';
export const GO_DECIMAL_IMPORT = 'github.com/shopspring/decimal';

const DATE_LAYOUTS: Partial<Record<ConstraintFormat, string>> = {
  date: '2006-01-02',
  'date-time': '2006-01-02T15:04:05Z07:00',
  time: '15:04:05',
};

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isBound = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
// Beyond this an integer bound loses digits in JavaScript and overflows an int64 parse.
const isIntegerBound = (value: unknown): value is number => isBound(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;

type Bound = { key: 'minimum' | 'exclusiveMinimum' | 'maximum' | 'exclusiveMaximum'; lower: boolean; exclusive: boolean };
const BOUNDS: readonly Bound[] = [
  { key: 'minimum', lower: true, exclusive: false },
  { key: 'exclusiveMinimum', lower: true, exclusive: true },
  { key: 'maximum', lower: false, exclusive: false },
  { key: 'exclusiveMaximum', lower: false, exclusive: true },
];

/** Integer bounds rounded inwards and made inclusive: `minimum: 17.5` is 18, `exclusiveMaximum: 130` is 129. */
function collectIntegerBounds(constraints: FieldConstraints): { lower: boolean; value: number }[] {
  return BOUNDS.flatMap(({ key, lower, exclusive }) => {
    const bound = constraints[key];
    if (!isIntegerBound(bound)) return [];
    const value = lower ? (exclusive ? Math.floor(bound) + 1 : Math.ceil(bound)) : exclusive ? Math.ceil(bound) - 1 : Math.floor(bound);
    return [{ lower, value }];
  });
}

const COMPARABLE: ReadonlySet<GoValueKind> = new Set(['text', 'integer', 'float', 'bool']);

/** A package-level pattern of one field, compiled once: `patternSignupCode`, `prefixSignupCode`. */
const buildPatternName = (field: GoRuleField, role: string): string => `${role}{TypeName}${field.goName}`;

const renderPatternVariable = (name: string, pattern: string): string => `var ${name} = regexp.MustCompile(${formatGoRegex(pattern)})`;

const AFFIXES = [
  ['startsWith', 'strings.HasPrefix', 'startswith', 'prefix'],
  ['endsWith', 'strings.HasSuffix', 'endswith', 'suffix'],
  ['includes', 'strings.Contains', 'contains', 'infix'],
] as const;

// go-playground/validator: https://pkg.go.dev/github.com/go-playground/validator/v10 (v10.30.6, read 2026-11-27).
const VALIDATOR_FORMATS: Record<ConstraintFormat, string> = {
  email: 'email',
  uuid: 'uuid',
  url: 'url',
  ipv4: 'ipv4',
  ipv6: 'ipv6',
  hostname: 'hostname',
  date: `datetime=${DATE_LAYOUTS.date}`,
  'date-time': `datetime=${DATE_LAYOUTS['date-time']}`,
  time: `datetime=${DATE_LAYOUTS.time}`,
};

/** The tag rules on one value. They carry no spec text: patterns and affixes are checked in code. */
function buildValidatorValueRules(kind: GoValueKind, constraints: FieldConstraints): string[] {
  if (kind === 'integer') return collectIntegerBounds(constraints).map(({ lower, value }) => `${lower ? 'gte' : 'lte'}=${value}`);
  if (kind === 'float') {
    return BOUNDS.flatMap(({ key, lower, exclusive }) => {
      const bound = constraints[key];
      return isBound(bound) ? [`${lower ? 'gt' : 'lt'}${exclusive ? '' : 'e'}=${formatGoNumber(bound)}`] : [];
    });
  }
  if (kind !== 'text') return [];
  const rules: string[] = [];
  if (constraints.format !== undefined) rules.push(VALIDATOR_FORMATS[constraints.format]);
  if (isCount(constraints.minLength) && constraints.minLength > 0) rules.push(`min=${constraints.minLength}`);
  if (isCount(constraints.maxLength)) rules.push(`max=${constraints.maxLength}`);
  return rules;
}

type Check = { field: string; list: boolean; kind: 'text' | 'decimal'; tag: string; test: string };

const DECIMAL_METHODS = { minimum: 'GreaterThanOrEqual', exclusiveMinimum: 'GreaterThan', maximum: 'LessThanOrEqual', exclusiveMaximum: 'LessThan' } as const;
const DECIMAL_TAGS = { minimum: 'gte', exclusiveMinimum: 'gt', maximum: 'lte', exclusiveMaximum: 'lt' } as const;

const buildDecimalTest = (key: Bound['key'], bound: number): string =>
  `func(number decimal.Decimal) bool { return number.${DECIMAL_METHODS[key]}(decimal.NewFromFloat(${formatGoNumber(bound)})) }`;

/** go-playground/validator: rules in the `binding` tag; patterns, affixes and decimal bounds in a struct-level check. */
export const GO_VALIDATOR_RULES: GoRuleSet = {
  validates: false,
  reservedFields: [],
  buildTagRules(field) {
    const { constraints } = field;
    const values = buildValidatorValueRules(field.kind, constraints);
    const rules: string[] = [];
    if (field.isList) {
      if (isCount(constraints.minItems) && constraints.minItems > 0) rules.push(`min=${constraints.minItems}`);
      if (isCount(constraints.maxItems)) rules.push(`max=${constraints.maxItems}`);
      // unique compares values as map keys: only for plain comparable scalars.
      if (constraints.uniqueItems === true && COMPARABLE.has(field.kind)) rules.push('unique');
      // A list of structs is checked item by item only with dive.
      if (field.kind === 'struct' || values.length > 0) rules.push('dive', ...values);
    } else {
      rules.push(...values);
    }
    if (field.required) rules.unshift('required');
    else if (rules.length > 0) rules.unshift('omitempty');
    return rules;
  },
  renderCode(fields) {
    const checks: Check[] = [];
    const variables: string[] = [];
    const declares: string[] = [];
    for (const field of fields) {
      const { constraints } = field;
      const add = (kind: Check['kind'], tag: string, test: string) => checks.push({ field: field.goName, list: field.isList, kind, tag, test });
      if (field.kind === 'text') {
        if (constraints.pattern !== undefined) {
          const name = buildPatternName(field, 'pattern');
          variables.push(renderPatternVariable(name, translatePattern(constraints.pattern)));
          declares.push(name);
          add('text', 'pattern', `${name}.MatchString`);
        }
        for (const [key, call, tag] of AFFIXES) {
          const text = constraints[key];
          if (text !== undefined) add('text', tag, `func(text string) bool { return ${call}(text, ${formatGoString(text)}) }`);
        }
      }
      if (field.kind === 'decimal') {
        for (const { key } of BOUNDS) {
          const bound = constraints[key];
          if (isBound(bound)) add('decimal', DECIMAL_TAGS[key], buildDecimalTest(key, bound));
        }
      }
    }
    if (checks.length === 0) return { blocks: [], imports: [], helpers: [], declares: [] };

    const lines = checks.map((check) => {
      const values = check.list ? `value.${check.field}` : `${check.kind === 'text' ? 'listText' : 'listNumber'}(value.${check.field})`;
      return `\t${check.kind === 'text' ? 'reportTexts' : 'reportNumbers'}(sl, ${values}, ${formatGoString(check.field)}, ${formatGoString(check.tag)}, ${check.test})`;
    });
    const check = [
      '// check{TypeName} checks the rules a struct tag cannot carry.',
      'func check{TypeName}(sl validator.StructLevel) {',
      '\tvalue, ok := sl.Current().Interface().({TypeName})',
      '\tif !ok {',
      '\t\treturn',
      '\t}',
      ...lines,
      '}',
    ].join('\n');
    const kinds = new Set(checks.map((entry) => entry.kind));
    return {
      blocks: [...(variables.length > 0 ? [variables.join('\n')] : []), check],
      imports: [
        GO_VALIDATOR_IMPORT,
        ...(variables.length > 0 ? ['regexp'] : []),
        ...(checks.some((entry) => entry.test.includes('strings.')) ? ['strings'] : []),
      ],
      helpers: [...(kinds.has('text') ? (['text-checks'] as const) : []), ...(kinds.has('decimal') ? (['decimal-checks'] as const) : [])],
      declares: [...declares, 'check{TypeName}'],
      structCheck: 'check{TypeName}',
    };
  },
};

// ozzo-validation v4.5.0: https://pkg.go.dev/github.com/go-ozzo/ozzo-validation/v4 (read 2026-11-27). Its string and
// length rules skip an empty value, so a rule that refuses "" adds NilOrNotEmpty: nil stays the presence rule's call.
const OZZO_FORMATS: Record<ConstraintFormat, string> = {
  email: 'is.EmailFormat',
  uuid: 'is.UUID',
  url: 'is.URL',
  ipv4: 'is.IPv4',
  ipv6: 'is.IPv6',
  hostname: 'is.Host',
  date: `validation.Date(${formatGoString(DATE_LAYOUTS.date!)})`,
  'date-time': `validation.Date(${formatGoString(DATE_LAYOUTS['date-time']!)})`,
  time: `validation.Date(${formatGoString(DATE_LAYOUTS.time!)})`,
};

const INT32_MAX = 2 ** 31 - 1;
// A constant beyond int32 is an int64, so the code still compiles where int is 32 bits wide.
const formatOzzoInteger = (value: number): string => (Math.abs(value) > INT32_MAX ? `int64(${value})` : String(value));

const OZZO_MESSAGES = { minimum: 'must be no less than', exclusiveMinimum: 'must be greater than', maximum: 'must be no greater than', exclusiveMaximum: 'must be less than' } as const;

const formatLength = (rule: string, min: number | undefined, max: number | undefined): string[] => {
  if (max === 0) return ['validation.Empty'];
  const lower = isCount(min) ? min : 0;
  const upper = isCount(max) ? max : 0;
  return lower > 0 || upper > 0 ? [`validation.${rule}(${lower}, ${upper})`] : [];
};

/** Whether a translated pattern accepts the empty text; ozzo's Match never sees "", so it decides NilOrNotEmpty. */
const acceptsEmpty = (pattern: string): boolean => new RegExp(pattern, 'u').test('');

type OzzoValueRules = { rules: string[]; variables: string[]; names: string[]; imports: string[]; helpers: GoHelper[] };

function buildOzzoValueRules(field: GoRuleField): OzzoValueRules {
  const { constraints, kind } = field;
  const out: OzzoValueRules = { rules: [], variables: [], names: [], imports: [], helpers: [] };
  if (kind === 'integer') {
    for (const { lower, value } of collectIntegerBounds(constraints)) out.rules.push(`validation.${lower ? 'Min' : 'Max'}(${formatOzzoInteger(value)}).ValidateEmpty()`);
    return out;
  }
  if (kind === 'float') {
    for (const { key, lower, exclusive } of BOUNDS) {
      const bound = constraints[key];
      if (isBound(bound)) out.rules.push(`validation.${lower ? 'Min' : 'Max'}(${formatGoFloat(bound)})${exclusive ? '.Exclusive()' : ''}.ValidateEmpty()`);
    }
    return out;
  }
  if (kind === 'decimal') {
    for (const { key } of BOUNDS) {
      const bound = constraints[key];
      if (!isBound(bound)) continue;
      out.rules.push(`decimalBound(${buildDecimalTest(key, bound)}, ${formatGoString(`${OZZO_MESSAGES[key]} ${formatGoNumber(bound)}`)})`);
      out.helpers.push('decimal-bound');
    }
    return out;
  }
  if (kind !== 'text') return out;

  const matches: string[] = [];
  let refusesEmpty = (isCount(constraints.minLength) && constraints.minLength > 0) || constraints.format !== undefined;
  if (constraints.format !== undefined) {
    out.rules.push(OZZO_FORMATS[constraints.format]);
    if (!(constraints.format in DATE_LAYOUTS)) out.imports.push(GO_OZZO_IS_IMPORT);
  }
  out.rules.push(...formatLength('RuneLength', constraints.minLength, constraints.maxLength));
  if (constraints.pattern !== undefined) {
    const pattern = translatePattern(constraints.pattern);
    const name = buildPatternName(field, 'pattern');
    out.variables.push(renderPatternVariable(name, pattern));
    out.names.push(name);
    matches.push(`validation.Match(${name})`);
    if (!acceptsEmpty(pattern)) refusesEmpty = true;
  }
  for (const [key, , , role] of AFFIXES) {
    const text = constraints[key];
    if (text === undefined) continue;
    const name = buildPatternName(field, role);
    out.variables.push(renderPatternVariable(name, translatePattern(buildTextCheckPattern(key, text))));
    out.names.push(name);
    matches.push(`validation.Match(${name})`);
    refusesEmpty = true;
  }
  if (out.variables.length > 0) out.imports.push('regexp');
  out.rules.push(...matches);
  if (refusesEmpty) out.rules.unshift('validation.NilOrNotEmpty');
  return out;
}

/** ozzo-validation: the rules as code in a `Validate() error` method, which Gin's handler calls after the bind. */
export const GO_OZZO_RULES: GoRuleSet = {
  validates: true,
  reservedFields: ['Validate'],
  buildTagRules: () => [],
  renderCode(fields) {
    const lines: string[] = [];
    const variables: string[] = [];
    const declares: string[] = [];
    const imports: string[] = [];
    const helpers = new Set<GoHelper>();
    for (const field of fields) {
      const { constraints } = field;
      const value = buildOzzoValueRules(field);
      variables.push(...value.variables);
      declares.push(...value.names);
      imports.push(...value.imports);
      for (const helper of value.helpers) helpers.add(helper);
      const rules: string[] = [];
      if (field.required) rules.push('validation.NotNil');
      if (field.isList) {
        if (isCount(constraints.minItems) && constraints.minItems > 0) rules.push('validation.NilOrNotEmpty');
        rules.push(...formatLength('Length', constraints.minItems, constraints.maxItems));
        if (constraints.uniqueItems === true && COMPARABLE.has(field.kind)) {
          rules.push(`uniqueItems[${field.element}]()`);
          helpers.add('unique-items');
        }
        if (value.rules.length > 0) rules.push(`validation.Each(${value.rules.join(', ')})`);
      } else {
        rules.push(...value.rules);
      }
      // ValidateStruct reaches a nested struct's own Validate only through a Field of it.
      if (rules.length > 0 || field.kind === 'struct') lines.push(`\t\tvalidation.Field(${[`&v.${field.goName}`, ...rules].join(', ')}),`);
    }
    const body = lines.length === 0 ? ['\treturn nil'] : ['\treturn validation.ValidateStruct(&v,', ...lines, '\t)'];
    const method = ['// Validate checks the rules the spec sets on {TypeName}.', 'func (v {TypeName}) Validate() error {', ...body, '}'].join('\n');
    return {
      blocks: [...(variables.length > 0 ? [variables.join('\n')] : []), method],
      imports: [...(lines.length > 0 ? [GO_OZZO_IMPORT] : []), ...imports, ...(helpers.has('decimal-bound') ? [GO_DECIMAL_IMPORT] : [])],
      helpers: [...helpers].sort(),
      declares,
    };
  },
};

/** The rule sets the SDK renders, by the declaration's `strategy`; any other strategy renders a plain struct. */
export const GO_RULE_SETS: Readonly<Record<string, GoRuleSet>> = { validator: GO_VALIDATOR_RULES, ozzo: GO_OZZO_RULES };

/** The code each helper adds to the package, and what it imports. */
export const GO_HELPERS: Readonly<Record<GoHelper, { code: string; imports: readonly string[] }>> = {
  'text-checks': {
    code: [
      'func listText(value *string) []string {\n\tif value == nil {\n\t\treturn nil\n\t}\n\treturn []string{*value}\n}',
      'func reportTexts(sl validator.StructLevel, values []string, field, tag string, ok func(string) bool) {\n\tfor _, text := range values {\n\t\tif !ok(text) {\n\t\t\tsl.ReportError(values, field, field, tag, "")\n\t\t\treturn\n\t\t}\n\t}\n}',
    ].join('\n\n'),
    imports: [GO_VALIDATOR_IMPORT],
  },
  'decimal-checks': {
    code: [
      'func listNumber(value *decimal.Decimal) []decimal.Decimal {\n\tif value == nil {\n\t\treturn nil\n\t}\n\treturn []decimal.Decimal{*value}\n}',
      'func reportNumbers(sl validator.StructLevel, values []decimal.Decimal, field, tag string, ok func(decimal.Decimal) bool) {\n\tfor _, number := range values {\n\t\tif !ok(number) {\n\t\t\tsl.ReportError(values, field, field, tag, "")\n\t\t\treturn\n\t\t}\n\t}\n}',
    ].join('\n\n'),
    imports: [GO_VALIDATOR_IMPORT, GO_DECIMAL_IMPORT],
  },
  'decimal-bound': {
    code: [
      '// decimalBound checks a decimal, or a pointer to one, against a bound; nil is left to the presence rules.',
      'func decimalBound(ok func(decimal.Decimal) bool, message string) validation.Rule {',
      '\treturn validation.By(func(value any) error {',
      '\t\tnumber, isDecimal := value.(decimal.Decimal)',
      '\t\tif pointer, isPointer := value.(*decimal.Decimal); isPointer && pointer != nil {',
      '\t\t\tnumber, isDecimal = *pointer, true',
      '\t\t}',
      '\t\tif !isDecimal || ok(number) {',
      '\t\t\treturn nil',
      '\t\t}',
      '\t\treturn validation.NewError("validation_decimal_bound", message)',
      '\t})',
      '}',
    ].join('\n'),
    imports: [GO_OZZO_IMPORT, GO_DECIMAL_IMPORT],
  },
  'unique-items': {
    code: [
      '// uniqueItems refuses a list that holds one value twice.',
      'func uniqueItems[T comparable]() validation.Rule {',
      '\treturn validation.By(func(value any) error {',
      '\t\titems, _ := value.([]T)',
      '\t\tseen := make(map[T]struct{}, len(items))',
      '\t\tfor _, item := range items {',
      '\t\t\tif _, found := seen[item]; found {',
      '\t\t\t\treturn validation.NewError("validation_unique_items", "must not hold the same value twice")',
      '\t\t\t}',
      '\t\t\tseen[item] = struct{}{}',
      '\t\t}',
      '\t\treturn nil',
      '\t})',
      '}',
    ].join('\n'),
    imports: [GO_OZZO_IMPORT],
  },
};

/** A mapping that only says "this style renders the constraint", per value and per item of a list. */
const supports = (annotation: string, args = '{value}'): ConstraintMapping => ({ annotation, annotationArgs: args, eachAnnotationArgs: args });

const buildFormatMappings = (spell: (format: ConstraintFormat) => string): Record<string, ConstraintMapping> =>
  Object.fromEntries((Object.keys(VALIDATOR_FORMATS) as ConstraintFormat[]).map((format) => [`format:${format}`, supports(spell(format), '')]));

/**
 * What GO_VALIDATOR_RULES renders, as manifest constraint mappings: the editor lists a constraint without one as left
 * out. The Go renderer itself reads the stored constraints, so these only tell what it supports.
 */
export const GO_VALIDATOR_CONSTRAINTS: Readonly<Record<string, ConstraintMapping>> = {
  ...buildFormatMappings((format) => VALIDATOR_FORMATS[format].split('=')[0]!),
  minLength: supports('min'),
  maxLength: supports('max'),
  pattern: supports('pattern', ''),
  startsWith: supports('startswith', ''),
  endsWith: supports('endswith', ''),
  includes: supports('contains', ''),
  minimum: supports('gte'),
  maximum: supports('lte'),
  exclusiveMinimum: supports('gt'),
  exclusiveMaximum: supports('lt'),
  minItems: supports('min'),
  maxItems: supports('max'),
  uniqueItems: supports('unique', ''),
};

/** What GO_OZZO_RULES renders, as manifest constraint mappings. */
export const GO_OZZO_CONSTRAINTS: Readonly<Record<string, ConstraintMapping>> = {
  ...buildFormatMappings((format) => OZZO_FORMATS[format].split('(')[0]!),
  minLength: supports('validation.RuneLength'),
  maxLength: supports('validation.RuneLength'),
  pattern: supports('validation.Match', ''),
  startsWith: supports('validation.Match', ''),
  endsWith: supports('validation.Match', ''),
  includes: supports('validation.Match', ''),
  minimum: supports('validation.Min'),
  maximum: supports('validation.Max'),
  exclusiveMinimum: supports('validation.Min'),
  exclusiveMaximum: supports('validation.Max'),
  minItems: supports('validation.Length'),
  maxItems: supports('validation.Length'),
  uniqueItems: supports('uniqueItems', ''),
};
