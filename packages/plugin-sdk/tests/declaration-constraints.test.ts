import { describe, expect, it } from 'bun:test';
import {
  buildConstraintMappings,
  CONSTRAINT_NAMES,
  declarationImports,
  filterApplicableConstraints,
  findPatternProblem,
  lintDeclaration,
  previewConstraintIssues,
  previewDeclaration,
  PYTHON,
  renderDeclaration,
  resolveConstraints,
  resolveConstraintTarget,
  TYPESCRIPT,
  TYPESCRIPT_VOCABULARY,
  type ConstraintMappings,
  type DataTypeDefinition,
  type DeclarationContributor,
  type DeclarationField,
  type FieldConstraints,
  type ModelDeclarationSpec,
} from '../src/declaration/index.js';
import { parseManifestV2 } from '../src/manifest.js';
import { CLASS_VALIDATOR_TYPE_MAPPINGS } from './fixtures/class-validator-type-mappings.js';
import { CLASS_VALIDATOR_CONSTRAINT_MAPPINGS } from './fixtures/class-validator-constraint-mappings.js';

const ZOD_CONSTRAINTS: ConstraintMappings = {
  minLength: { 'typescript+zod': { check: '.min({value})' } },
  maxLength: { 'typescript+zod': { check: '.max({value})' } },
  pattern: { 'typescript+zod': { check: '.regex({value})' } },
  'format:email': { 'typescript+zod': { type: 'z.email()' } },
  minimum: { 'typescript+zod': { check: '.gte({value})' } },
  exclusiveMinimum: { 'typescript+zod': { check: '.gt({value})' } },
  minItems: { 'typescript+zod': { check: '.min({value})' } },
};

const ZOD: DeclarationContributor = {
  id: 'genara/zod',
  contributes: {
    typeMappings: {
      STRING: { 'typescript+zod': { type: 'z.string()' } },
      INTEGER: { 'typescript+zod': { type: 'z.number().int()' } },
    },
    constraintMappings: ZOD_CONSTRAINTS,
    modelDeclaration: {
      id: 'zod',
      strategy: 'zod',
      imports: ["import { z } from 'zod';"],
      header: 'export const {typeName}Schema = z.object({',
      footer: '});',
      fieldLine: '  {name}: {type},',
      emptyBody: '',
      arrayTemplate: 'z.array({type})',
      optionalTemplate: '{type}.optional()',
      constraintTemplate: '{type}{checks}',
      constraintSeparator: '',
    },
    declarationStyles: [{ id: 'zod' }],
  },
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
  arrayAnnotation: 'IsArray',
  optionalAnnotation: 'IsOptional',
};

const CLASS_VALIDATOR_PLUGIN: DeclarationContributor = {
  id: 'genara/class-validator',
  contributes: { modelDeclaration: CLASS_VALIDATOR, declarationStyles: [{ id: 'class-validator' }], typeMappings: CLASS_VALIDATOR_TYPE_MAPPINGS, constraintMappings: CLASS_VALIDATOR_CONSTRAINT_MAPPINGS },
};

const vocabulary = new Map(TYPESCRIPT_VOCABULARY.map((definition) => [definition.id, definition]));

const preview = (
  style: 'zod' | 'class-validator',
  fields: { name: string; type: string; isArray?: boolean; isRequired?: boolean; constraints?: FieldConstraints }[],
) => {
  const input = {
    ref: { kind: 'plugin' as const, pluginId: style === 'zod' ? ZOD.id : CLASS_VALIDATOR_PLUGIN.id, style },
    contributors: [ZOD, CLASS_VALIDATOR_PLUGIN],
    name: 'User',
    fields: fields.map((field) => ({ isArray: false, isRequired: true, ...field })),
  };
  return { code: previewDeclaration(input), issues: previewConstraintIssues(input) };
};

describe('constraints in a chain style (zod)', () => {
  it('appends the checks to the type, in vocabulary order', () => {
    const { code, issues } = preview('zod', [
      { name: 'name', type: 'STRING', constraints: { maxLength: 10, minLength: 5 } },
    ]);
    expect(code).toContain('  name: z.string().min(5).max(10),');
    expect(issues).toEqual([]);
  });

  it('puts item checks inside the array and list checks outside, before optional', () => {
    const { code } = preview('zod', [
      { name: 'tags', type: 'STRING', isArray: true, isRequired: false, constraints: { minLength: 2, minItems: 1 } },
    ]);
    expect(code).toContain('  tags: z.array(z.string().min(2)).min(1).optional(),');
  });

  it('replaces the type for a format and keeps checking the rest', () => {
    const { code } = preview('zod', [{ name: 'mail', type: 'STRING', constraints: { format: 'email', minLength: 3 } }]);
    expect(code).toContain('  mail: z.email().min(3),');
  });

  it('writes a pattern as an escaped regex literal', () => {
    const { code } = preview('zod', [{ name: 'path', type: 'STRING', constraints: { pattern: '^a/b\\/c$' } }]);
    expect(code).toContain('.regex(/^a\\/b\\/c$/u)');
  });

  it('writes a pattern in the form every language reads alike: \\d as [0-9], . without line breaks', () => {
    const { code, issues } = preview('zod', [{ name: 'code', type: 'STRING', constraints: { pattern: '^\\d+.$' } }]);
    expect(code).toContain('.regex(/^[0-9]+[^\\n\\r]$/u)');
    expect(issues).toEqual([]);
  });

  it('leaves out a pattern outside the shared subset as unsupported, with the reason', () => {
    const { code, issues } = preview('zod', [{ name: 'price', type: 'STRING', constraints: { pattern: '(?<=\\$)\\d+', minLength: 1 } }]);
    expect(code).toContain('  price: z.string().min(1),');
    expect(issues).toEqual([
      {
        field: 'price',
        skipped: [
          {
            name: 'pattern',
            reason: 'unsupported',
            pattern: { code: 'lookaround', message: expect.stringContaining('lookbehind') },
          },
        ],
      },
    ]);
  });

  it('writes a text check as a string literal, and skips one the style has no mapping for', () => {
    const { code, issues } = preview('zod', [{ name: 'code', type: 'STRING', constraints: { startsWith: 'ord_' } }]);
    expect(code).toContain('  code: z.string(),');
    expect(issues).toEqual([{ field: 'code', skipped: [{ name: 'startsWith', reason: 'unsupported' }] }]);
  });

  it('reports what it leaves out instead of failing the render', () => {
    const { code, issues } = preview('zod', [
      { name: 'age', type: 'INTEGER', constraints: { minimum: 0, multipleOf: 2, minLength: 1 } },
      { name: 'list', type: 'STRING', isArray: true, constraints: { uniqueItems: true } },
    ]);
    expect(code).toContain('  age: z.number().int().gte(0),');
    expect(issues).toEqual([
      { field: 'age', skipped: [{ name: 'minLength', reason: 'inapplicable' }, { name: 'multipleOf', reason: 'unsupported' }] },
      { field: 'list', skipped: [{ name: 'uniqueItems', reason: 'unsupported' }] },
    ]);
  });
});

describe('constraints in an annotation style (class-validator)', () => {
  it('adds the decorators with their arguments and imports them', () => {
    const { code } = preview('class-validator', [
      { name: 'name', type: 'STRING', constraints: { minLength: 5, maxLength: 10, format: 'uuid' } },
    ]);
    expect(code).toContain('  @IsString()\n  @IsUUID()\n  @MinLength(5)\n  @MaxLength(10)\n  name: string;');
  });

  it('checks every item of an array with { each: true }, and the list with Array*', () => {
    const { code } = preview('class-validator', [
      { name: 'mails', type: 'STRING', isArray: true, constraints: { format: 'email', maxItems: 3, uniqueItems: true } },
    ]);
    expect(code).toContain('@IsEmail({}, { each: true })');
    expect(code).toContain('@ArrayMaxSize(3)');
    expect(code).toContain('@ArrayUnique()');
  });

  it('renders the network and date formats with their decorators, per item on an array', () => {
    const { code, issues } = preview('class-validator', [
      { name: 'at', type: 'STRING', constraints: { format: 'date-time' } },
      { name: 'day', type: 'STRING', constraints: { format: 'date' } },
      { name: 'clock', type: 'STRING', constraints: { format: 'time' } },
      { name: 'hosts', type: 'STRING', isArray: true, constraints: { format: 'hostname' } },
      { name: 'v4', type: 'STRING', constraints: { format: 'ipv4' } },
      { name: 'v6', type: 'STRING', isArray: true, constraints: { format: 'ipv6' } },
    ]);
    expect(code).toContain('@IsRFC3339()\n  at: string;');
    expect(code).toContain('@Matches(/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u)\n  day: string;');
    expect(code).toContain('@Matches(/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\\.[0-9]+)?)?$/u)\n  clock: string;');
    expect(code).toContain('@IsFQDN({ require_tld: false }, { each: true })');
    expect(code).toContain("@IsIP('4')\n  v4: string;");
    expect(code).toContain("@IsIP('6', { each: true })");
    expect(issues).toEqual([]);
  });

  it('renders starts-with and ends-with as an escaped Matches, contains as Contains', () => {
    const { code, issues } = preview('class-validator', [
      { name: 'file', type: 'STRING', constraints: { startsWith: 'a/b.', endsWith: '(1).pdf', includes: "it's" } },
      { name: 'codes', type: 'STRING', isArray: true, constraints: { startsWith: 'ord_' } },
    ]);
    expect(code).toContain("  @Matches(/^a\\/b\\./u)\n  @Matches(/\\(1\\)\\.pdf$/u)\n  @Contains('it\\'s')\n  file: string;");
    expect(code).toContain('@Matches(/^ord_/u, { each: true })');
    expect(issues).toEqual([]);
  });

  it('leaves out an exclusive bound, which class-validator has no decorator for', () => {
    const { code, issues } = preview('class-validator', [
      { name: 'price', type: 'DOUBLE', constraints: { exclusiveMinimum: 0, maximum: 99.5 } },
    ]);
    expect(code).toContain('@Max(99.5)');
    expect(code).not.toContain('@Min');
    expect(issues).toEqual([{ field: 'price', skipped: [{ name: 'exclusiveMinimum', reason: 'unsupported' }] }]);
  });

  it('collects the constraint decorators into the import line', () => {
    const field: DeclarationField = {
      name: 'name',
      isArray: false,
      isRequired: true,
      resolved: { type: 'string', imports: ["import { Extra } from 'x';"], annotations: ['IsString'] },
      constraints: {
        itemChecks: [],
        listChecks: [],
        annotations: [{ name: 'MinLength', argument: '1' }],
        imports: ["import { Extra } from 'x';", "import { Other } from 'y';"],
        skipped: [],
      },
    };
    expect(declarationImports(CLASS_VALIDATOR, [field], TYPESCRIPT)).toEqual([
      "import { IsString, MinLength } from 'class-validator';",
      "import { Extra } from 'x';",
      "import { Other } from 'y';",
    ]);
  });
});

describe('resolveConstraints', () => {
  const resolve = (constraints: FieldConstraints | undefined, overrides: Partial<Parameters<typeof resolveConstraints>[0]> = {}) =>
    resolveConstraints({
      constraints,
      mappings: CLASS_VALIDATOR_CONSTRAINT_MAPPINGS,
      target: TYPESCRIPT.target('class-validator'),
      valueTarget: 'text',
      isArray: false,
      literals: TYPESCRIPT,
      acceptsChecks: false,
      ...overrides,
    });

  it('returns nothing for a field without constraints', () => {
    expect(resolve(undefined)).toBeUndefined();
  });

  it('ignores an unset flag and marks broken values invalid', () => {
    const resolved = resolve({ minLength: -1, maxLength: 1.5, pattern: '(', uniqueItems: false }, { isArray: true });
    expect(resolved?.skipped).toEqual([
      { name: 'minLength', reason: 'invalid' },
      { name: 'maxLength', reason: 'invalid' },
      { name: 'pattern', reason: 'invalid', pattern: { code: 'invalid', message: expect.stringContaining('pattern does not compile') } },
    ]);
  });

  it('marks an unknown format and a non-positive multipleOf invalid', () => {
    expect(resolve({ format: 'ip' as 'email' })?.skipped).toEqual([{ name: 'format', reason: 'invalid' }]);
    expect(resolve({ multipleOf: 0 }, { valueTarget: 'number' })?.skipped).toEqual([{ name: 'multipleOf', reason: 'invalid' }]);
    expect(resolve({ minimum: Number.NaN }, { valueTarget: 'number' })?.skipped).toEqual([{ name: 'minimum', reason: 'invalid' }]);
  });

  it('marks an empty, an overlong, a multi-line and a half-surrogate text check invalid', () => {
    expect(resolve({ endsWith: 'a\ud800' })?.skipped).toEqual([{ name: 'endsWith', reason: 'invalid' }]);
    expect(resolve({ startsWith: '', endsWith: 'x'.repeat(201), includes: 'a\nb' })?.skipped).toEqual([
      { name: 'startsWith', reason: 'invalid' },
      { name: 'endsWith', reason: 'invalid' },
      { name: 'includes', reason: 'invalid' },
    ]);
    expect(resolve({ includes: 'x'.repeat(200) })?.skipped).toEqual([]);
  });

  it('fills value and regex in one pass, so a text that spells a placeholder stays as typed', () => {
    const mappings = { startsWith: { 'typescript+class-validator': { annotation: 'Check', annotationArgs: '{value}, {regex}' } } };
    expect(resolve({ startsWith: '{regex}' }, { mappings })?.annotations).toEqual([
      { name: 'Check', argument: "'{regex}', /^\\{regex\\}/u" },
    ]);
  });

  it('cannot check items with a decorator that has no each-variant', () => {
    const mappings = { minItems: { 'typescript+class-validator': { annotation: 'ArrayMinSize' } }, minLength: { 'typescript+class-validator': { annotation: 'MinLength', annotationArgs: '{value}' } } };
    expect(resolve({ minLength: 1 }, { mappings, isArray: true })?.skipped).toEqual([{ name: 'minLength', reason: 'unsupported' }]);
    expect(resolve({ minItems: 1 }, { mappings, isArray: true })?.annotations).toEqual([{ name: 'ArrayMinSize', argument: '' }]);
  });

  it('treats a check as unsupported when the declaration collects no checks', () => {
    const mappings = { minLength: { typescript: { check: '.min({value})' } } };
    expect(resolve({ minLength: 1 }, { mappings })?.skipped).toEqual([{ name: 'minLength', reason: 'unsupported' }]);
  });

  it('takes the most specific selector', () => {
    const mappings = {
      minLength: { typescript: { check: '.general({value})' }, 'typescript+zod': { check: '.min({value})' } },
    };
    const resolved = resolve({ minLength: 2 }, { mappings, target: TYPESCRIPT.target('zod'), acceptsChecks: true });
    expect(resolved?.listChecks).toEqual(['.min(2)']);
  });
});

describe('python constraints', () => {
  it('renders a pattern as a quoted string and checks through Annotated', () => {
    const spec: ModelDeclarationSpec = {
      id: 'pydantic',
      strategy: 'pydantic',
      language: 'python',
      header: 'class {TypeName}(BaseModel):',
      footer: '',
      fieldLine: '    {name}: {type}',
      emptyBody: '    pass',
      optionalTemplate: '{type} | None = None',
      constraintTemplate: 'Annotated[{type}, Field({checks})]',
    };
    const resolved = resolveConstraints({
      constraints: { pattern: '^\\d+"$', maxLength: 4 },
      mappings: {
        pattern: { 'python+pydantic': { check: 'pattern={value}' } },
        maxLength: { 'python+pydantic': { check: 'max_length={value}', imports: ['from typing import Annotated'] } },
      },
      target: PYTHON.target('pydantic'),
      valueTarget: 'text',
      isArray: false,
      literals: PYTHON,
      acceptsChecks: true,
    });
    const field: DeclarationField = {
      name: 'code',
      isArray: false,
      isRequired: false,
      resolved: { type: 'str', imports: [], annotations: [] },
      ...(resolved ? { constraints: resolved } : {}),
    };
    expect(renderDeclaration(spec, [field], PYTHON)).toContain(
      '    code: Annotated[str, Field(max_length=4, pattern="^[0-9]+\\"$")] | None = None',
    );
    expect(PYTHON.constraintMappings).toEqual({ 'format:date': { python: { type: 'date', imports: ['from datetime import date'] } } });
  });
});

describe('applicability', () => {
  const extended: DataTypeDefinition = {
    id: 'EMAIL',
    label: 'Email',
    semantics: 'text',
    base: 'STRING',
    source: 'genara/extended-types',
    mappings: {},
  };
  const loop: DataTypeDefinition = { ...extended, id: 'LOOP', base: 'LOOP' };
  const orphan: DataTypeDefinition = { ...extended, id: 'ORPHAN', base: 'MISSING' };
  const withExtras = new Map([...vocabulary, ['EMAIL', extended], ['LOOP', loop], ['ORPHAN', orphan]]);

  it('follows base to the core type and keeps BIGINT out of number constraints', () => {
    expect(resolveConstraintTarget(withExtras, 'EMAIL')).toBe('text');
    expect(resolveConstraintTarget(withExtras, 'LOOP')).toBe('text');
    expect(resolveConstraintTarget(withExtras, 'ORPHAN')).toBe('text');
    expect(resolveConstraintTarget(withExtras, 'string')).toBe('text');
    expect(resolveConstraintTarget(withExtras, 'INTEGER')).toBe('number');
    expect(resolveConstraintTarget(withExtras, 'DOUBLE')).toBe('number');
    expect(resolveConstraintTarget(withExtras, 'BIGINT')).toBeUndefined();
    expect(resolveConstraintTarget(withExtras, 'BOOLEAN')).toBeUndefined();
    expect(resolveConstraintTarget(withExtras, 'Address')).toBeUndefined();
  });

  it('lists the array constraints only for an array', () => {
    expect(filterApplicableConstraints(undefined, false)).toEqual([]);
    expect(filterApplicableConstraints(undefined, true)).toEqual(['minItems', 'maxItems', 'uniqueItems']);
    expect(filterApplicableConstraints('number', false)).toContain('multipleOf');
    expect(CONSTRAINT_NAMES).toHaveLength(15);
  });

  it('names what is wrong with a pattern', () => {
    expect(findPatternProblem('')).toBe('pattern is empty');
    expect(findPatternProblem('a\nb')).toBe('pattern contains a line break');
    expect(findPatternProblem('a b')).toBe('pattern contains a line break');
    expect(findPatternProblem('[')).toStartWith('pattern does not compile');
    expect(findPatternProblem('(?<=a)b')).toContain('lookbehind');
    expect(findPatternProblem('^a+$')).toBeUndefined();
  });
});

describe('merging and checking the tables', () => {
  it('refuses a second mapping for the same constraint and selector', () => {
    expect(() =>
      buildConstraintMappings({ minLength: { typescript: { check: 'a' } } }, [{ minLength: { typescript: { check: 'b' } } }]),
    ).toThrow('Constraint "minLength" already has a mapping for "typescript"');
    expect(buildConstraintMappings({}, [{ minLength: { typescript: { check: 'a' } } }])).toEqual({
      minLength: { typescript: { check: 'a' } },
    });
  });

  it('lints a constraintTemplate without its placeholders', () => {
    const issues = lintDeclaration({ ...CLASS_VALIDATOR, constraintTemplate: '{type}{nope}' });
    expect(issues.map((issue) => issue.message)).toContain('constraintTemplate needs {type} and {checks}');
    expect(lintDeclaration({ ...CLASS_VALIDATOR, constraintTemplate: '{type}{checks}' })).toEqual([]);
  });

  it('accepts constraintMappings and the template keys in a manifest', () => {
    const manifest = {
      manifestVersion: 2,
      id: 'example/zod',
      version: '1.0.0',
      displayName: 'Zod',
      description: 'x',
      vendor: 'x',
      engines: { genara: '^2.0.0', spec: '^9.0.0' },
      main: 'src/apply.ts',
      target: 'service',
      contributes: {
        constraintMappings: ZOD_CONSTRAINTS,
        modelDeclaration: ZOD.contributes!.modelDeclaration,
      },
    };
    const parsed = parseManifestV2(manifest);
    expect(parsed.ok).toBe(true);
    expect(parseManifestV2({ ...manifest, contributes: { constraintMappings: { minLength: { typescript: { nope: 1 } } } } }).ok).toBe(false);
  });
});
