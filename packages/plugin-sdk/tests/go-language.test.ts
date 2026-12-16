import { describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildDeclarationFields,
  buildGoFileName,
  buildGoUnexportedName,
  convertGoPattern,
  declarationConstraintMappings,
  declarationVocabulary,
  formatGoComment,
  formatGoFloat,
  formatGoImports,
  formatGoNumber,
  formatGoRegex,
  formatGoString,
  GO,
  GO_BUILTINS,
  GO_HELPERS,
  GO_OZZO_CONSTRAINTS,
  GO_VALIDATOR_CONSTRAINTS,
  GO_WIRE_TAGS,
  lintDeclaration,
  previewConstraintIssues,
  previewDeclaration,
  previewDeclarationNotices,
  renderDeclaration,
  renderGoDeclaration,
  renderProjectEnum,
  resolveDeclaration,
  type ConstraintMapping,
  type DeclarationContributor,
  type DeclarationField,
  type ModelDeclarationSpec,
  type PreviewField,
  type PreviewStyleRef,
} from '../src/declaration/index.js';

const declaration = (strategy: string, tags: string): ModelDeclarationSpec => ({
  id: strategy,
  strategy,
  language: 'go',
  header: 'type {TypeName} struct {',
  footer: '}',
  fieldLine: `\t{name} {type} \`${tags}\``,
  emptyBody: '',
  optionalMarker: ',omitempty',
  nullableTemplate: '*{type}',
});

const contributor = (id: string, strategy: string, table: Readonly<Record<string, ConstraintMapping>>, tags: string): DeclarationContributor => ({
  id,
  contributes: {
    constraintMappings: Object.fromEntries(Object.entries(table).map(([key, mapping]) => [key, { [`go+${strategy}`]: mapping }])),
    modelDeclaration: declaration(strategy, tags),
    declarationStyles: [{ id: strategy }],
  },
});

const CONTRIBUTORS = [
  contributor('genara/go-validator', 'validator', GO_VALIDATOR_CONSTRAINTS, `${GO_WIRE_TAGS} binding:"{annotations}"`),
  contributor('genara/go-ozzo-validation', 'ozzo', GO_OZZO_CONSTRAINTS, GO_WIRE_TAGS),
];
const VALIDATOR: PreviewStyleRef = { kind: 'plugin', pluginId: 'genara/go-validator', style: 'validator' };
const OZZO: PreviewStyleRef = { kind: 'plugin', pluginId: 'genara/go-ozzo-validation', style: 'ozzo' };
const STRUCT: PreviewStyleRef = { kind: 'builtin', style: 'struct' };

const field = (name: string, type: string, extra: Partial<PreviewField> = {}): PreviewField => ({ name, type, isRequired: false, isArray: false, ...extra });

const preview = (ref: PreviewStyleRef, fields: PreviewField[], name = 'sign up'): string =>
  previewDeclaration({ ref, contributors: CONTRIBUTORS, name, fields, language: 'go' })!;

/** The declared fields as the export builds them, for calls that need the whole rendered declaration. */
function declare(ref: PreviewStyleRef, fields: PreviewField[]): { spec: ModelDeclarationSpec; declared: DeclarationField[] } {
  const { spec, profile } = resolveDeclaration(ref, CONTRIBUTORS, 'go')!;
  const declared = buildDeclarationFields(spec, fields, declarationVocabulary(profile, CONTRIBUTORS), profile, declarationConstraintMappings(profile, CONTRIBUTORS));
  return { spec, declared };
}

describe('Go names', () => {
  it('writes exported names with Go initialisms', () => {
    expect(GO.propertyName('user_id')).toBe('UserID');
    expect(GO.propertyName('loadHttpUrl')).toBe('LoadHTTPURL');
    expect(GO.propertyName('ORDER_STATUS')).toBe('OrderStatus');
    expect(GO.propertyName('iPhone')).toBe('IPhone');
    expect(GO.propertyName('2fa')).toBe('Field2fa');
    expect(GO.propertyName('—')).toBe('Field');
    expect(GO.typeName('order line')).toBe('OrderLine');
    expect(GO.className('x', 'Model')).toBe('X');
    expect(GO.className('', 'Model')).toBe('Model');
    expect(GO.className('a')).toBe('A');
    expect(GO.functionName('get user')).toBe('GetUser');
    expect(GO.functionName('', 'Handle')).toBe('Handle');
    expect(GO.methodName('validate')).toBe('Validate');
    expect(GO.methodName('', 'Run')).toBe('Run');
    expect(GO.memberName!('in transit')).toBe('InTransit');
    expect(GO.buildTypeKey('order_line')).toBe(GO.buildTypeKey('OrderLine'));
  });

  it('keeps unexported names off keywords and predeclared identifiers', () => {
    expect(GO.variableName('URL path')).toBe('urlPath');
    expect(GO.variableName('type')).toBe('type_');
    expect(GO.parameterName('string')).toBe('string_');
    expect(buildGoUnexportedName('2x')).toBe('value2x');
    expect(buildGoUnexportedName('', 'item')).toBe('item');
  });

  it('never writes a file name go build skips or constrains', () => {
    expect(GO.moduleName('Order Line')).toBe('order_line');
    expect(buildGoFileName('order test')).toBe('order_test_');
    expect(buildGoFileName('sync linux')).toBe('sync_linux_');
    expect(buildGoFileName('linux')).toBe('linux');
    expect(buildGoFileName('2fa')).toBe('file_2fa');
    expect(buildGoFileName('', 'models')).toBe('models');
  });

  it('numbers a taken name the Go way', () => {
    const taken = new Set(['Name']);
    expect(GO.uniqueName('Name', taken)).toBe('Name2');
    expect(GO.target('validator')).toEqual({ language: 'go', framework: 'gin', strategies: ['validator'] });
  });
});

describe('Go literals', () => {
  it('escapes what would leave a string or hide in it', () => {
    expect(formatGoString('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
    expect(formatGoString('\u0000﻿‮\u0085')).toBe('"\\u0000\\ufeff\\u202e\\u0085"');
    expect(formatGoString('\uD800x')).toBe('"�x"');
  });

  it('keeps a comment on one visible line', () => {
    expect(formatGoComment(' a\r\nb\rc\nd\u0000﻿‮ ')).toBe('a b c d');
  });

  it('writes numbers Go reads back alike', () => {
    expect(formatGoNumber(-0)).toBe('0');
    expect(formatGoNumber(1e21)).toBe('1e+21');
    expect(formatGoFloat(1)).toBe('1.0');
    expect(formatGoFloat(-0)).toBe('0.0');
    expect(formatGoFloat(0.5)).toBe('0.5');
  });

  it('turns a translated pattern into ASCII RE2', () => {
    expect(convertGoPattern('^\\u0041[\\u00e4-ö]\\\\u0041$')).toBe('^\\x{0041}[\\x{00E4}-\\x{00F6}]\\\\u0041$');
    expect(convertGoPattern('\\p{L}+')).toBe('\\p{L}+');
    expect(formatGoRegex('^a"$')).toBe('`^a"$`');
    expect(formatGoRegex('^a\\.b$')).toBe('`^a\\.b$`');
    expect(formatGoRegex('^a`b$')).toBe('"^a`b$"');
  });

  it('writes an import block with the standard library first', () => {
    expect(formatGoImports([])).toBe('');
    expect(formatGoImports(['time', 'regexp', 'time'])).toBe('import (\n\t"regexp"\n\t"time"\n)');
    expect(formatGoImports(['github.com/shopspring/decimal', 'validation github.com/go-ozzo/ozzo-validation/v4', 'strings'])).toBe(
      'import (\n\t"strings"\n\n\tvalidation "github.com/go-ozzo/ozzo-validation/v4"\n\t"github.com/shopspring/decimal"\n)',
    );
  });
});

describe('Go enums', () => {
  it('declares a typed const block, members prefixed with the type', () => {
    expect(
      renderProjectEnum(
        {
          name: 'order status',
          description: 'Where an\norder is',
          kind: 'string',
          members: [
            { name: 'paid', value: 'PAID' },
            { name: 'in transit', value: 'IN "TRANSIT"', description: 'on the way' },
            { name: 'In-Transit', value: 'X' },
          ],
        },
        'go',
      ),
    ).toBe(
      [
        '// OrderStatus Where an order is',
        'type OrderStatus string',
        '',
        '// The values of OrderStatus.',
        'const (',
        '\tOrderStatusPaid OrderStatus = "PAID"',
        '\t// on the way',
        '\tOrderStatusInTransit  OrderStatus = "IN \\"TRANSIT\\""',
        '\tOrderStatusInTransit2 OrderStatus = "X"',
        ')',
      ].join('\n'),
    );
  });

  it('picks the number type from the values, and writes an empty enum as its type', () => {
    expect(renderProjectEnum({ name: 'level', kind: 'number', members: [{ name: 'low', value: 1 }] }, 'go')).toContain('type Level int64\n');
    expect(renderProjectEnum({ name: 'ratio', kind: 'number', members: [{ name: 'half', value: 0.5 }] }, 'go')).toContain('\tRatioHalf Ratio = 0.5');
    expect(renderProjectEnum({ name: '2', kind: 'string', members: [] }, 'go')).toBe('type Enum2 string');
  });
});

describe('Go declarations', () => {
  it('lets {value} into a field line, and {annotations} anywhere in a tag', () => {
    expect(lintDeclaration(GO_BUILTINS.struct!)).toEqual([]);
    expect(lintDeclaration({ ...declaration('validator', `${GO_WIRE_TAGS} binding:"{annotations}"`), annotationImport: 'github.com/go-playground/validator/v10' })).toEqual([]);
  });

  it('writes a plain struct: a pointer only for a value that may be missing or null, or a struct', () => {
    expect(
      preview(STRUCT, [
        field('name', 'STRING', { isRequired: true }),
        field('nick', 'STRING', { isRequired: true, isNullable: true }),
        field('born', 'DATE'),
        field('amount', 'NUMBER', { isRequired: true }),
        field('extra', 'UNKNOWN', { isRequired: true }),
        field('owner', 'customer', { isRequired: true }),
        field('tags', 'STRING', { isArray: true, constraints: { maxItems: 2 } }),
      ]),
    ).toBe(
      [
        'type SignUp struct {',
        '\tName   string          `json:"name" form:"name"`',
        '\tNick   *string         `json:"nick" form:"nick"`',
        '\tBorn   *time.Time      `json:"born,omitempty" form:"born"`',
        '\tAmount decimal.Decimal `json:"amount" form:"amount"`',
        '\tExtra  any             `json:"extra" form:"extra"`',
        '\tOwner  *Customer       `json:"owner" form:"owner"`',
        '\tTags   []string        `json:"tags,omitempty" form:"tags"`',
        '}',
      ].join('\n'),
    );
  });

  it('writes an empty struct and keeps the type name a placeholder for the generator', () => {
    const { spec } = declare(STRUCT, []);
    expect(renderDeclaration(spec, [], GO)).toBe('type {TypeName} struct {\n}');
  });

  it('refuses a field name no struct tag can carry', () => {
    const { spec, declared } = declare(STRUCT, [field('a b', 'STRING')]);
    expect(() => renderGoDeclaration(spec, declared)).toThrow('field "a b" is no name a Go struct tag can carry');
    expect(() => preview(STRUCT, [field('a"b', 'STRING')])).toThrow('is no name a Go struct tag can carry');
  });

  it('renders validator tags and the struct-level checks tags cannot carry', () => {
    const code = preview(VALIDATOR, [
      field('email', 'STRING', { isRequired: true, constraints: { format: 'email', minLength: 3, maxLength: 120 } }),
      field('code', 'STRING', { constraints: { pattern: '^[A-Z]{3}\\u002D\\d+$', startsWith: 'A"`\\', endsWith: 'Z', includes: '-' } }),
      field('age', 'INTEGER', { isRequired: true, constraints: { minimum: 17.5, exclusiveMinimum: 16.2, maximum: 130.7, exclusiveMaximum: 130 } }),
      field('budget', 'NUMBER', { constraints: { minimum: 0.1, exclusiveMinimum: 0, maximum: 9, exclusiveMaximum: 1e21 } }),
      field('tags', 'STRING', { isArray: true, constraints: { minItems: 1, maxItems: 5, uniqueItems: true, minLength: 2, pattern: '^[a-z]+$' } }),
      field('prices', 'NUMBER', { isArray: true, constraints: { minimum: 0, uniqueItems: true } }),
      field('ratio', 'DOUBLE', { constraints: { exclusiveMinimum: 0, minimum: 0.5, maximum: 1, exclusiveMaximum: 2 } }),
      field('owners', 'customer', { isArray: true }),
      field('day', 'DATE', { constraints: { format: 'date' } }),
      field('at', 'STRING', { constraints: { format: 'date-time' } }),
      field('clock', 'STRING', { constraints: { format: 'time' } }),
      field('huge', 'INTEGER', { constraints: { maximum: 1e300 } }),
      field('flag', 'BOOLEAN', { isRequired: true, isNullable: true }),
    ]);
    expect(code).toContain('\tEmail  *string           `json:"email" form:"email" binding:"required,email,min=3,max=120"`');
    expect(code).toContain('\tCode   *string           `json:"code,omitempty" form:"code"`');
    expect(code).toContain('binding:"required,gte=18,gte=17,lte=130,lte=129"`');
    expect(code).toContain('binding:"omitempty,min=1,max=5,unique,dive,min=2"`');
    expect(code).toContain('\tPrices []decimal.Decimal `json:"prices,omitempty" form:"prices"`');
    expect(code).toContain('binding:"omitempty,gte=0.5,gt=0,lte=1,lt=2"`');
    expect(code).toContain('\tOwners []Customer        `json:"owners,omitempty" form:"owners" binding:"omitempty,dive"`');
    expect(code).toContain('binding:"omitempty,datetime=2006-01-02"`');
    expect(code).toContain('binding:"omitempty,datetime=2006-01-02T15:04:05Z07:00"`');
    expect(code).toContain('binding:"omitempty,datetime=15:04:05"`');
    expect(code).toContain('\tHuge   *int32            `json:"huge,omitempty" form:"huge"`');
    expect(code).toContain('\tFlag   *bool             `json:"flag" form:"flag"`');
    expect(code).toContain('var patternSignUpCode = regexp.MustCompile(`^[A-Z]{3}-[0-9]+$`)\nvar patternSignUpTags = regexp.MustCompile(`^[a-z]+$`)');
    expect(code).toContain('\treportTexts(sl, listText(value.Code), "Code", "contains", func(text string) bool { return strings.Contains(text, "-") })');
    expect(code).toContain('\treportTexts(sl, value.Tags, "Tags", "pattern", patternSignUpTags.MatchString)');
    expect(code).toContain('\treportNumbers(sl, listNumber(value.Budget), "Budget", "gt", func(number decimal.Decimal) bool { return number.GreaterThan(decimal.NewFromFloat(0)) })');
    expect(code).toContain('\treportNumbers(sl, listNumber(value.Budget), "Budget", "lte", func(number decimal.Decimal) bool { return number.LessThanOrEqual(decimal.NewFromFloat(9)) })');
    expect(code).toContain('\treportNumbers(sl, value.Prices, "Prices", "gte",');
  });

  it('says what the file needs beside the declaration', () => {
    const { spec, declared } = declare(VALIDATOR, [field('code', 'STRING', { constraints: { pattern: '^a$', startsWith: 'a' } }), field('budget', 'NUMBER', { constraints: { minimum: 1 } })]);
    const rendered = renderGoDeclaration(spec, declared);
    expect(rendered.imports.sort()).toEqual(['github.com/go-playground/validator/v10', 'github.com/shopspring/decimal', 'regexp', 'strings']);
    expect(rendered.helpers).toEqual(['text-checks', 'decimal-checks']);
    expect(rendered.structCheck).toBe('check{TypeName}');
    expect(rendered.declares).toEqual(['{TypeName}', 'pattern{TypeName}Code', 'check{TypeName}']);
    expect(rendered.validates).toBe(false);

    const plain = declare(VALIDATOR, [field('name', 'STRING', { isRequired: true })]);
    expect(renderGoDeclaration(plain.spec, plain.declared)).toEqual({
      text: 'type {TypeName} struct {\n\tName *string `json:"name" form:"name" binding:"required"`\n}',
      imports: [],
      helpers: [],
      declares: ['{TypeName}'],
      validates: false,
    });
    const affix = declare(VALIDATOR, [field('code', 'STRING', { constraints: { endsWith: 'z' } })]);
    expect(renderGoDeclaration(affix.spec, affix.declared).imports.sort()).toEqual(['github.com/go-playground/validator/v10', 'strings']);
    const decimal = declare(VALIDATOR, [field('budget', 'NUMBER', { constraints: { maximum: 1 } })]);
    expect(renderGoDeclaration(decimal.spec, decimal.declared).helpers).toEqual(['decimal-checks']);
  });

  it('renders ozzo-validation rules in a Validate method', () => {
    const code = preview(OZZO, [
      field('email', 'STRING', { isRequired: true, constraints: { format: 'email', maxLength: 120 } }),
      field('code', 'STRING', { constraints: { pattern: '^[A-Z]*$', startsWith: 'A', endsWith: 'Z', includes: '-' } }),
      field('nick', 'STRING', { constraints: { pattern: '^[a-z]+$', minLength: 2 } }),
      field('blank', 'STRING', { constraints: { maxLength: 0 } }),
      field('age', 'INTEGER', { isRequired: true, constraints: { minimum: 18, exclusiveMaximum: 130, maximum: 5e9 } }),
      field('budget', 'NUMBER', { constraints: { minimum: 0.1, exclusiveMinimum: 0, maximum: 9, exclusiveMaximum: 1e21 } }),
      field('ratio', 'DOUBLE', { constraints: { exclusiveMinimum: 0, minimum: 1, maximum: 2, exclusiveMaximum: 3 } }),
      field('tags', 'STRING', { isArray: true, constraints: { minItems: 1, maxItems: 5, uniqueItems: true, format: 'uuid' } }),
      field('none', 'STRING', { isArray: true, constraints: { maxItems: 0 } }),
      field('prices', 'NUMBER', { isArray: true, constraints: { uniqueItems: true } }),
      field('owner', 'customer', {}),
      field('day', 'STRING', { constraints: { format: 'date' } }),
      field('at', 'STRING', { constraints: { format: 'date-time' } }),
      field('clock', 'STRING', { constraints: { format: 'time' } }),
      field('host', 'STRING', { constraints: { format: 'hostname' } }),
      field('extra', 'UNKNOWN', { isRequired: true }),
      field('validate', 'BOOLEAN'),
    ]);
    expect(code).toContain('\tValidate2 *bool             `json:"validate,omitempty" form:"validate"`');
    expect(code).toContain('var patternSignUpCode = regexp.MustCompile(`^[A-Z]*$`)\nvar prefixSignUpCode = regexp.MustCompile(`^A`)\nvar suffixSignUpCode = regexp.MustCompile(`Z$`)\nvar infixSignUpCode = regexp.MustCompile(`-`)');
    expect(code).toContain('// Validate checks the rules the spec sets on SignUp.\nfunc (v SignUp) Validate() error {\n\treturn validation.ValidateStruct(&v,');
    expect(code).toContain('\t\tvalidation.Field(&v.Email, validation.NotNil, validation.NilOrNotEmpty, is.EmailFormat, validation.RuneLength(0, 120)),');
    expect(code).toContain('\t\tvalidation.Field(&v.Code, validation.NilOrNotEmpty, validation.Match(patternSignUpCode), validation.Match(prefixSignUpCode),');
    expect(code).toContain('\t\tvalidation.Field(&v.Nick, validation.NilOrNotEmpty, validation.RuneLength(2, 0), validation.Match(patternSignUpNick)),');
    expect(code).toContain('\t\tvalidation.Field(&v.Blank, validation.Empty),');
    expect(code).toContain('validation.Min(18).ValidateEmpty(), validation.Max(int64(5000000000)).ValidateEmpty(), validation.Max(129).ValidateEmpty()');
    expect(code).toContain('decimalBound(func(number decimal.Decimal) bool { return number.GreaterThan(decimal.NewFromFloat(0)) }, "must be greater than 0")');
    expect(code).toContain('"must be no greater than 9"');
    expect(code).toContain('validation.Min(1.0).ValidateEmpty(), validation.Min(0.0).Exclusive().ValidateEmpty(), validation.Max(2.0).ValidateEmpty(), validation.Max(3.0).Exclusive().ValidateEmpty()');
    expect(code).toContain('\t\tvalidation.Field(&v.Tags, validation.NilOrNotEmpty, validation.Length(1, 5), uniqueItems[string](), validation.Each(validation.NilOrNotEmpty, is.UUID)),');
    expect(code).toContain('\t\tvalidation.Field(&v.None, validation.Empty),');
    expect(code).not.toContain('&v.Prices');
    expect(code).toContain('\t\tvalidation.Field(&v.Owner),');
    expect(code).toContain('validation.Date("2006-01-02")');
    expect(code).toContain('validation.Date("2006-01-02T15:04:05Z07:00")');
    expect(code).toContain('validation.Date("15:04:05")');
    expect(code).toContain('is.Host');
    expect(code).toContain('\t\tvalidation.Field(&v.Extra, validation.NotNil),');
  });

  it('says what an ozzo declaration needs beside it', () => {
    const { spec, declared } = declare(OZZO, [
      field('budget', 'NUMBER', { constraints: { minimum: 1 } }),
      field('tags', 'STRING', { isArray: true, constraints: { uniqueItems: true } }),
      field('day', 'STRING', { constraints: { format: 'date' } }),
    ]);
    const rendered = renderGoDeclaration(spec, declared);
    expect(rendered.imports.sort()).toEqual(['github.com/shopspring/decimal', 'validation github.com/go-ozzo/ozzo-validation/v4']);
    expect(rendered.helpers).toEqual(['decimal-bound', 'unique-items']);
    expect(rendered.validates).toBe(true);
    expect(rendered.structCheck).toBeUndefined();
    const patterns = declare(OZZO, [field('code', 'STRING', { constraints: { pattern: '^a$', startsWith: 'a', endsWith: 'b', includes: 'c' } })]);
    expect(renderGoDeclaration(patterns.spec, patterns.declared).declares).toEqual(['{TypeName}', 'pattern{TypeName}Code', 'prefix{TypeName}Code', 'suffix{TypeName}Code', 'infix{TypeName}Code']);

    const empty = declare(OZZO, [field('note', 'STRING')]);
    expect(renderGoDeclaration(empty.spec, empty.declared).text).toEndWith('func (v {TypeName}) Validate() error {\n\treturn nil\n}');
    expect(renderGoDeclaration(empty.spec, empty.declared).imports).toEqual([]);
  });

  it('renders a project enum field as its type, with no rules of a struct', () => {
    const { spec, declared } = declare(VALIDATOR, [field('status', 'order status', { isArray: true })]);
    const enumField = { ...declared[0]!, resolved: { ...declared[0]!.resolved, isEnum: true } };
    expect(renderGoDeclaration(spec, [enumField]).text).toContain('\tStatus []OrderStatus `json:"status,omitempty" form:"status"`');
  });

  it('keeps a type it cannot name as written and adds the comments the spec holds', () => {
    const { spec, declared } = declare(VALIDATOR, [field('raw', 'map[string]any', { isRequired: true }), field('id', 'STRING')]);
    const rendered = renderGoDeclaration(spec, declared, { typeComment: 'is a "test"\n*/ x', fieldComments: new Map([['id', 'The\nkey']]) });
    expect(rendered.text).toBe(
      [
        '// {TypeName} is a "test" */ x',
        'type {TypeName} struct {',
        '\tRaw *map[string]any `json:"raw" form:"raw" binding:"required"`',
        '\t// The key',
        '\tID *string `json:"id,omitempty" form:"id"`',
        '}',
      ].join('\n'),
    );
  });

  it('renders a plain struct for a strategy no rule set knows, and keeps a field line it cannot align', () => {
    const odd = { ...declaration('other', 'json:"{value}"'), fieldLine: '\t{name} {type}' };
    const { declared } = declare(VALIDATOR, [field('name', 'STRING', { isRequired: true }), field('nickname', 'STRING')]);
    expect(renderGoDeclaration(odd, declared).text).toBe('type {TypeName} struct {\n\tName     string\n\tNickname *string\n}');
    const bare = { ...odd, fieldLine: '{name}' };
    expect(renderGoDeclaration(bare, declared).text).toBe('type {TypeName} struct {\nName\nNickname\n}');
  });

  it('lists only what the style leaves out, and says null where it can', () => {
    const fields = [field('size', 'DOUBLE', { isRequired: true, isNullable: true, constraints: { minimum: 1, multipleOf: 2 } })];
    expect(previewConstraintIssues({ ref: VALIDATOR, contributors: CONTRIBUTORS, fields, language: 'go' })).toEqual([{ field: 'size', skipped: [{ name: 'multipleOf', reason: 'unsupported' }] }]);
    expect(previewConstraintIssues({ ref: STRUCT, contributors: CONTRIBUTORS, fields, language: 'go' })[0]!.skipped.map((entry) => entry.name)).toEqual(['minimum', 'multipleOf']);
    expect(preview(VALIDATOR, fields)).toContain('`json:"size" form:"size" binding:"omitempty,gte=1"`');
    expect(previewDeclarationNotices({ ref: OZZO, contributors: CONTRIBUTORS, fields, language: 'go' })).toEqual([]);
    expect(previewDeclarationNotices({ ref: OZZO, contributors: CONTRIBUTORS, fields: [field('user_id', 'STRING'), field('userId', 'STRING')], language: 'go' })).toEqual([
      { kind: 'name-collision', name: 'UserID', fields: ['user_id', 'userId'] },
    ]);
    expect(preview(OZZO, [field('user_id', 'STRING'), field('userId', 'STRING')])).toContain('\tUserID2 *string `json:"userId,omitempty" form:"userId"`');
  });

  it('ships the helper code every rule refers to', () => {
    expect(Object.keys(GO_HELPERS).sort()).toEqual(['decimal-bound', 'decimal-checks', 'text-checks', 'unique-items']);
    expect(GO_HELPERS['text-checks'].code).toContain('func reportTexts(');
  });
});

// The real gofmt; the SDK pipeline image has no Go, so it skips there.
const gofmt = Bun.which('gofmt');

describe.skipIf(gofmt === null)('gofmt on generated Go', () => {
  it('finds nothing to change in any style', () => {
    const fields = [
      field('email', 'STRING', { isRequired: true, constraints: { format: 'email', maxLength: 120 } }),
      field('code', 'STRING', { constraints: { pattern: '^[A-Z]{3}$', startsWith: 'A"`\\' } }),
      field('budget', 'NUMBER', { constraints: { minimum: 0.1 } }),
      field('tags', 'STRING', { isArray: true, constraints: { uniqueItems: true, minLength: 2 } }),
      field('ok', 'BOOLEAN', { isRequired: true }),
    ];
    const enumCode = renderProjectEnum({ name: 'status', kind: 'string', members: [{ name: 'a', value: 'A' }, { name: 'longer name', value: 'B', description: 'b' }, { name: 'c', value: 'C' }] }, 'go');
    const source = [
      'package api',
      ...[STRUCT, VALIDATOR, OZZO].map((ref, index) => preview(ref, fields, `type ${index}`)),
      enumCode,
      ...Object.values(GO_HELPERS).map((helper) => helper.code),
    ].join('\n\n');
    const root = mkdtempSync(join(tmpdir(), 'sdk-gofmt-'));
    writeFileSync(join(root, 'models.go'), `${source}\n`);
    const run = Bun.spawnSync([gofmt!, '-l', 'models.go'], { cwd: root });
    expect(run.stderr.toString()).toBe('');
    expect(run.stdout.toString()).toBe('');
  });
});
