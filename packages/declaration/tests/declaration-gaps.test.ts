import { describe, expect, it } from 'bun:test';
import {
  buildVocabulary,
  collectDeclarationNotices,
  filterApplicableConstraints,
  filterApplicableFormats,
  findFieldNameCollisions,
  findTypeNameCollisions,
  lintDeclaration,
  previewConstraintIssues,
  previewDeclaration,
  previewDeclarationNotices,
  PYTHON,
  PYTHON_BUILTINS,
  PYTHON_VOCABULARY,
  renderDeclaration,
  renderModelDeclaration,
  resolveConstraints,
  resolveConstraintTarget,
  resolveFieldNaming,
  resolveRenderedTypeId,
  resolveType,
  TYPESCRIPT,
  TYPESCRIPT_BUILTINS,
  TYPESCRIPT_VOCABULARY,
  type DeclarationContributor,
  type DeclarationField,
  type ModelDeclarationSpec,
  type PreviewField,
} from '../src/index.js';

const PYDANTIC: ModelDeclarationSpec = {
  id: 'pydantic',
  strategy: 'pydantic',
  language: 'python',
  imports: ['from pydantic import BaseModel'],
  header: 'class {TypeName}(BaseModel):',
  footer: '',
  fieldLine: '    {name}: {type}',
  emptyBody: '    pass',
  arrayTemplate: 'list[{type}]',
  optionalTemplate: '{type} | None = None',
  nullableTemplate: '{type} | None',
  nullishTemplate: '{type} | None = None',
  constraintTemplate: 'Annotated[{type}, Field({checks})]',
  validation: 'schema',
  schemaExpression: '{TypeName}',
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import Field', 'from pydantic import ConfigDict'],
  aliasConfig: '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
};

const ZOD: ModelDeclarationSpec = {
  id: 'zod',
  strategy: 'zod',
  header: 'export const {typeName}Schema = z.object({',
  footer: '});',
  fieldLine: '  {name}: {type},',
  emptyBody: '',
  arrayTemplate: 'z.array({type})',
  optionalTemplate: '{type}.optional()',
  nullableTemplate: '{type}.nullable()',
  nullishTemplate: '{type}.nullish()',
};

const CLASS_VALIDATOR: ModelDeclarationSpec = {
  id: 'class-validator',
  strategy: 'class-validator',
  header: 'export class {TypeName} {',
  footer: '}',
  fieldLine: '{annotations}  {name}{optional}: {type};',
  emptyBody: '',
  annotationImport: 'class-validator',
  optionalMarker: '?',
  optionalAnnotation: 'IsOptional',
  nullableTemplate: '{type} | null',
  nullableAnnotation: 'ValidateIf',
  nullableAnnotationArgument: '(_object, value) => value !== null',
};

const py = buildVocabulary(PYTHON_VOCABULARY);
const ts = buildVocabulary(TYPESCRIPT_VOCABULARY);
const field = (name: string, over: Partial<PreviewField> = {}): PreviewField => ({ name, type: 'STRING', isArray: false, isRequired: true, ...over });

describe('isNullable', () => {
  it('keeps "may be absent" and "may be null" apart in a TypeScript interface', () => {
    const fields = [field('a'), field('b', { isRequired: false }), field('c', { isNullable: true }), field('d', { isRequired: false, isNullable: true })];
    expect(renderModelDeclaration(TYPESCRIPT_BUILTINS.interface!, 'Note', fields, ts, TYPESCRIPT)).toBe(
      ['export interface Note {', '  a: string;', '  b?: string;', '  c: string | null;', '  d?: string | null;', '}'].join('\n'),
    );
  });

  it('chains nullable, and nullish for both, in zod', () => {
    const fields = [field('c', { isNullable: true, isArray: true }), field('d', { isRequired: false, isNullable: true })];
    const vocabulary = buildVocabulary(TYPESCRIPT_VOCABULARY, [], { STRING: { 'typescript+zod': { type: 'z.string()' } } });
    expect(renderModelDeclaration(ZOD, 'Note', fields, vocabulary, TYPESCRIPT)).toContain(
      '  c: z.array(z.string()).nullable(),\n  d: z.string().nullish(),',
    );
  });

  it('composes nullable then optional when a style has no nullish template', () => {
    const style: ModelDeclarationSpec = { ...ZOD, nullishTemplate: undefined };
    expect(renderModelDeclaration(style, 'Note', [field('d', { isRequired: false, isNullable: true })], ts, TYPESCRIPT)).toContain(
      '  d: string.nullable().optional(),',
    );
  });

  it('makes a required pydantic field nullable without a default, an optional one keeps it', () => {
    const fields = [field('a', { isNullable: true }), field('b', { isRequired: false, isNullable: true }), field('c', { isRequired: false })];
    expect(renderModelDeclaration(PYDANTIC, 'Note', fields, py, PYTHON)).toBe(
      'class Note(BaseModel):\n    a: str | None\n    b: str | None = None\n    c: str | None = None',
    );
  });

  it('validates a required nullable field only when it is not null, and types it with null', () => {
    const declared: DeclarationField[] = [
      { name: 'due', isArray: false, isRequired: true, isNullable: true, resolved: { type: 'string', imports: [], annotations: ['IsString'] } },
      { name: 'note', isArray: false, isRequired: false, isNullable: true, resolved: { type: 'string', imports: [], annotations: ['IsString'] } },
    ];
    expect(renderDeclaration(CLASS_VALIDATOR, declared, TYPESCRIPT)).toBe(
      [
        'export class {TypeName} {',
        '  @IsString()',
        '  @ValidateIf((_object, value) => value !== null)',
        '  due: string | null;',
        '  @IsString()',
        '  @IsOptional()',
        '  note?: string | null;',
        '}',
      ].join('\n'),
    );
  });

  it('gives an optional field its own argument, and one that may be null as well the nullish annotation', () => {
    const style: ModelDeclarationSpec = { ...CLASS_VALIDATOR, optionalAnnotation: 'ValidateIf', optionalAnnotationArgument: '(_object, value) => value !== undefined', nullishAnnotation: 'IsOptional' };
    const at = (name: string, isRequired: boolean, isNullable: boolean): DeclarationField => ({ name, isArray: false, isRequired, isNullable, resolved: { type: 'string', imports: [], annotations: [] } });
    expect(renderDeclaration(style, [at('a', true, false), at('b', false, false), at('c', true, true), at('d', false, true)], TYPESCRIPT)).toBe(
      [
        'export class {TypeName} {',
        '  a: string;',
        '  @ValidateIf((_object, value) => value !== undefined)',
        '  b?: string;',
        '  @ValidateIf((_object, value) => value !== null)',
        '  c: string | null;',
        '  @IsOptional()',
        '  d?: string | null;',
        '}',
      ].join('\n'),
    );
    // Without a nullish annotation both cases share the optional one, argument included.
    expect(renderDeclaration({ ...style, nullishAnnotation: undefined }, [at('d', false, true)], TYPESCRIPT)).toContain('  @ValidateIf((_object, value) => value !== undefined)\n  d?: string | null;');
  });

  it('renders a nullable annotation without an argument as a plain annotation', () => {
    const style: ModelDeclarationSpec = { ...CLASS_VALIDATOR, nullableAnnotationArgument: undefined, nullableAnnotation: 'IsNullable' };
    const declared: DeclarationField[] = [{ name: 'x', isArray: false, isRequired: true, isNullable: true, resolved: { type: 'string', imports: [], annotations: [] } }];
    expect(renderDeclaration(style, declared, TYPESCRIPT)).toContain('  @IsNullable()\n');
  });

  it('ignores nullability on an enum style and on the Python built-ins without a default', () => {
    expect(renderModelDeclaration(TYPESCRIPT_BUILTINS.enum!, 'Kind', [field('a', { isNullable: true })], ts, TYPESCRIPT)).toContain("  a = 'a',");
    expect(renderModelDeclaration(PYTHON_BUILTINS.dataclass!, 'Note', [field('a', { isNullable: true }), field('b', { isRequired: false, isNullable: true })], py, PYTHON)).toBe(
      '@dataclass\nclass Note:\n    a: str | None\n    b: str | None',
    );
  });
});

describe('field naming and wire names', () => {
  it('aliases a keyword and an imported type name, and opens the body with the alias config once', () => {
    const fields = [field('class'), field('date', { type: 'DATE', isRequired: false }), field('id')];
    expect(renderModelDeclaration(PYDANTIC, 'Line', fields, py, PYTHON)).toBe(
      [
        'class Line(BaseModel):',
        '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
        '    class_: Annotated[str, Field(alias="class")]',
        '    date_: Annotated[datetime | None, Field(alias="date")] = None',
        '    id: str',
      ].join('\n'),
    );
    expect(renderModelDeclaration(PYDANTIC, 'Line', [field('id')], py, PYTHON)).not.toContain('model_config');
  });

  it('renames a keyword without an alias where the style has none, and says so', () => {
    expect(resolveFieldNaming(PYTHON_BUILTINS.dataclass!, 'class', PYTHON)).toEqual({ attribute: 'class_', renamed: true });
    expect(resolveFieldNaming(PYTHON_BUILTINS.dataclass!, 'str', PYTHON)).toEqual({ attribute: 'str', renamed: false });
    expect(resolveFieldNaming(PYDANTIC, 'class', PYTHON)).toEqual({ attribute: 'class_', alias: 'class', renamed: false });
    expect(resolveFieldNaming(TYPESCRIPT_BUILTINS.interface!, 'class', TYPESCRIPT)).toEqual({ attribute: 'class', renamed: false });
  });

  it('treats a changed case as a rename', () => {
    const snake: ModelDeclarationSpec = { ...TYPESCRIPT_BUILTINS.interface!, nameCase: 'snake' };
    expect(resolveFieldNaming(snake, 'userId', TYPESCRIPT)).toEqual({ attribute: 'user_id', renamed: true });
    expect(resolveFieldNaming({ ...snake, aliasTemplate: '{type} /* {alias} */' }, 'userId', TYPESCRIPT)).toEqual({
      attribute: 'user_id',
      alias: 'userId',
      renamed: false,
    });
    expect(resolveFieldNaming(TYPESCRIPT_BUILTINS['enum-pascal']!, 'last login', TYPESCRIPT)).toEqual({ attribute: 'LastLogin', renamed: false });
  });
});

describe('name collisions', () => {
  it('finds fields that end up under one name', () => {
    expect(findFieldNameCollisions(PYDANTIC, [{ name: 'class' }, { name: 'class_' }, { name: 'id' }], PYTHON)).toEqual([
      { name: 'class_', fields: ['class', 'class_'] },
    ]);
    const snake: ModelDeclarationSpec = { ...TYPESCRIPT_BUILTINS.interface!, nameCase: 'snake' };
    expect(findFieldNameCollisions(snake, [{ name: 'userId' }, { name: 'user_id' }], TYPESCRIPT)).toEqual([{ name: 'user_id', fields: ['userId', 'user_id'] }]);
    expect(findFieldNameCollisions(TYPESCRIPT_BUILTINS['enum-pascal']!, [{ name: 'url' }, { name: 'URL' }], TYPESCRIPT)).toEqual([
      { name: 'Url', fields: ['url', 'URL'] },
    ]);
    expect(findFieldNameCollisions(TYPESCRIPT_BUILTINS.interface!, [{ name: 'url' }, { name: 'URL' }], TYPESCRIPT)).toEqual([]);
  });

  it('finds types that end up as one class or one file, by the profile key', () => {
    expect(findTypeNameCollisions(['Order Item', 'order-item', 'OrderItem', 'Customer'], TYPESCRIPT.buildTypeKey)).toEqual([
      { name: 'order-item', types: ['Order Item', 'order-item', 'OrderItem'] },
    ]);
    expect(findTypeNameCollisions(['url', 'URL', 'Order Item', 'OrderItem', 'class', 'class_'], PYTHON.buildTypeKey)).toEqual([
      { name: 'OrderItem', types: ['Order Item', 'OrderItem'] },
      { name: 'class_', types: ['class', 'class_'] },
    ]);
  });
});

describe('collectDeclarationNotices', () => {
  const resolved = { type: 'str', imports: [], annotations: [] };

  it('reports collisions, renames, unsupported nullability and type fallbacks', () => {
    const fields: DeclarationField[] = [
      { name: 'class', isArray: false, isRequired: true, resolved },
      { name: 'class_', isArray: false, isRequired: true, isNullable: true, resolved },
      { name: 'price', isArray: false, isRequired: true, resolved: { ...resolved, type: 'float', fallback: { type: 'MONEY', base: 'DOUBLE' } } },
    ];
    const style: ModelDeclarationSpec = { ...PYTHON_BUILTINS.dataclass!, nullableTemplate: undefined, nullishTemplate: undefined };
    expect(collectDeclarationNotices(style, fields, PYTHON)).toEqual([
      { kind: 'name-collision', name: 'class_', fields: ['class', 'class_'] },
      { kind: 'renamed', field: 'class', name: 'class_' },
      { kind: 'nullable-unsupported', field: 'class_' },
      { kind: 'type-fallback', field: 'price', type: 'MONEY', base: 'DOUBLE' },
    ]);
  });

  it('accepts nullability through a nullish template or an annotation, and on enums not at all', () => {
    const optional: DeclarationField = { name: 'a', isArray: false, isRequired: false, isNullable: true, resolved };
    expect(collectDeclarationNotices({ ...ZOD, nullableTemplate: undefined }, [optional], TYPESCRIPT)).toEqual([]);
    expect(collectDeclarationNotices({ ...ZOD, nullableTemplate: undefined }, [{ ...optional, isRequired: true }], TYPESCRIPT)).toEqual([
      { kind: 'nullable-unsupported', field: 'a' },
    ]);
    expect(collectDeclarationNotices({ ...CLASS_VALIDATOR, nullableTemplate: undefined }, [{ ...optional, isRequired: true }], TYPESCRIPT)).toEqual([]);
    expect(collectDeclarationNotices(TYPESCRIPT_BUILTINS.enum!, [{ ...optional, isRequired: true }], TYPESCRIPT)).toEqual([]);
  });
});

describe('type fallback', () => {
  it('marks a plugin type that renders as its base for a target without a mapping', () => {
    const vocabulary = buildVocabulary(PYTHON_VOCABULARY, [
      { id: 'MONEY', label: 'Money', semantics: 'number', base: 'DOUBLE', source: 'genara/extended-types', mappings: { typescript: { type: 'Decimal' } } },
    ]);
    expect(resolveType(vocabulary, 'MONEY', PYTHON.target('pydantic'))).toEqual({
      type: 'float',
      imports: [],
      annotations: [],
      fallback: { type: 'MONEY', base: 'DOUBLE' },
    });
    expect(resolveType(vocabulary, 'DOUBLE', PYTHON.target()).fallback).toBeUndefined();
  });
});

describe('date without time', () => {
  it('lets a DATE carry only the date format, and text every format', () => {
    expect(resolveConstraintTarget(py, 'DATE')).toBe('temporal');
    expect(filterApplicableConstraints('temporal', false)).toEqual(['format']);
    expect(filterApplicableConstraints('temporal', true)).toEqual(['format', 'minItems', 'maxItems', 'uniqueItems']);
    expect(filterApplicableFormats('temporal')).toEqual(['date']);
    expect(filterApplicableFormats('text')).toContain('email');
    expect(filterApplicableFormats('number')).toEqual([]);
    expect(filterApplicableFormats(undefined)).toEqual([]);
  });

  it('renders a date-only DATE as the text type with the date format', () => {
    expect(resolveRenderedTypeId(py, 'DATE', { format: 'date' })).toBe('STRING');
    expect(resolveRenderedTypeId(py, 'date', { format: 'date' })).toBe('STRING');
    expect(resolveRenderedTypeId(py, 'DATE', undefined)).toBe('DATE');
    expect(resolveRenderedTypeId(py, 'STRING', { format: 'date' })).toBe('STRING');
    expect(resolveRenderedTypeId(new Map(), 'DATE', { format: 'date' })).toBe('DATE');
  });

  it('skips another format on a DATE, and the date format where the caller did not resolve the type', () => {
    const resolve = (format: 'email' | 'date') =>
      resolveConstraints({
        constraints: { format },
        mappings: {},
        target: TYPESCRIPT.target(),
        valueTarget: 'temporal',
        isArray: false,
        literals: TYPESCRIPT,
        acceptsChecks: false,
      })?.skipped;
    expect(resolve('email')).toEqual([{ name: 'format', reason: 'inapplicable' }]);
    expect(resolve('date')).toEqual([{ name: 'format', reason: 'unsupported' }]);
  });

  it('writes a date-only field as an ISO date string in TypeScript and as date in Python', () => {
    const due = field('due', { type: 'DATE', constraints: { format: 'date' } });
    const at = field('at', { type: 'DATE' });
    expect(renderModelDeclaration(TYPESCRIPT_BUILTINS.interface!, 'Bill', [due, at], ts, TYPESCRIPT)).toContain('  due: string;\n  at: Date;');
    expect(renderModelDeclaration(PYDANTIC, 'Bill', [due, at], py, PYTHON)).toBe('class Bill(BaseModel):\n    due: date\n    at: datetime');
    expect(previewConstraintIssues({ ref: { kind: 'builtin', style: 'dataclass' }, contributors: [], fields: [due], language: 'python' })).toEqual([]);
  });
});

describe('previewDeclarationNotices', () => {
  const contributors: DeclarationContributor[] = [
    { id: 'genara/pydantic', contributes: { modelDeclaration: PYDANTIC, declarationStyles: [{ id: 'pydantic' }] } },
  ];

  it('reports through the same style resolution the preview uses', () => {
    const fields = [field('class'), field('class_')];
    expect(previewDeclaration({ ref: { kind: 'plugin', pluginId: 'genara/pydantic', style: 'pydantic' }, contributors, name: 'X', fields })).toContain('class_');
    expect(previewDeclarationNotices({ ref: { kind: 'plugin', pluginId: 'genara/pydantic', style: 'pydantic' }, contributors, fields })).toEqual([
      { kind: 'name-collision', name: 'class_', fields: ['class', 'class_'] },
    ]);
    expect(previewDeclarationNotices({ ref: { kind: 'plugin', pluginId: 'genara/missing', style: 'x' }, contributors, fields })).toEqual([]);
  });
});

describe('lint of the new templates', () => {
  it('needs {type} in the nullable and nullish templates and knows no placeholder in aliasConfig', () => {
    const issues = lintDeclaration({ ...ZOD, nullableTemplate: '.nullable()', nullishTemplate: '{type}.nullish({x})', aliasConfig: '{TypeName}' });
    expect(issues.map((issue) => issue.field)).toEqual(['aliasConfig', 'nullishTemplate', 'nullableTemplate']);
  });

  it('counts a nullable annotation as an annotation that needs an import', () => {
    const issues = lintDeclaration({ ...CLASS_VALIDATOR, fieldLine: '  {name}: {type};', annotationImport: undefined, optionalAnnotation: undefined });
    expect(issues.some((issue) => issue.field === 'annotationImport')).toBe(true);
  });
});
