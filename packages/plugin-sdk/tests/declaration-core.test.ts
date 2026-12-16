import { describe, expect, it } from 'bun:test';
import {
  buildVocabulary,
  declarationImports,
  declarationSegments,
  resolveType,
  TYPESCRIPT,
  TYPESCRIPT_VOCABULARY,
  type DataTypeDefinition,
  type DeclarationField,
  type ModelDeclarationSpec,
} from '../src/declaration/index.js';
import { CLASS_VALIDATOR_TYPE_MAPPINGS } from './fixtures/class-validator-type-mappings.js';

const MONEY: DataTypeDefinition = {
  id: 'MONEY',
  label: 'Money',
  semantics: 'number',
  source: 'genara/extended-types',
  mappings: { typescript: { type: 'Decimal' } },
};

const DOUBLE: DataTypeDefinition = {
  id: 'DOUBLE',
  label: 'Double',
  semantics: 'number',
  source: 'core',
  mappings: { typescript: { type: 'number' } },
};

const TYPESCRIPT_BASE: DataTypeDefinition[] = [DOUBLE];

const target = (framework = 'nestjs', ...strategies: string[]) => ({
  language: 'typescript',
  framework,
  strategies,
});

const field = (overrides: Partial<DeclarationField> = {}): DeclarationField => ({
  name: 'amount',
  isArray: false,
  isRequired: true,
  resolved: { type: 'Decimal', imports: [], annotations: [] },
  ...overrides,
});

const spec: ModelDeclarationSpec = {
  id: 'class-validator',
  strategy: 'class-validator',
  header: 'export class {TypeName} {',
  footer: '}',
  fieldLine: '{annotations}  {name}{optional}: {type};',
  emptyBody: '',
  annotationImport: 'class-validator',
  arrayAnnotation: 'IsArray',
  optionalAnnotation: 'IsOptional',
};

describe('buildVocabulary', () => {
  it('refuses a type two sources both claim', () => {
    const mine = { ...MONEY, source: 'genara/money' };

    expect(() => buildVocabulary([MONEY], [mine])).toThrow(
      'Data type "MONEY" is claimed by both genara/extended-types and genara/money',
    );
  });

  // Same source twice is a rebuild, not a conflict -- the later definition simply wins.
  it('lets one source restate its own type', () => {
    const vocabulary = buildVocabulary([MONEY], [{ ...MONEY, label: 'Amount' }]);

    expect(vocabulary.get('MONEY')?.label).toBe('Amount');
  });

  it('refuses a mapping for a type nobody declared', () => {
    expect(() => buildVocabulary([MONEY], [], { CURRENCY: { typescript: { type: 'string' } } })).toThrow(
      'Mapping for unknown data type "CURRENCY"',
    );
  });

  // A base type may be refined for a selector it does not have yet, never overwritten: two
  // plugins silently fighting over one selector is the bug this prevents.
  it('refuses a second mapping for a selector the type already has', () => {
    expect(() => buildVocabulary([MONEY], [], { MONEY: { typescript: { type: 'number' } } })).toThrow(
      'Data type "MONEY" already has a mapping for "typescript"',
    );
  });

  it('accepts a refinement for a selector the type does not have yet', () => {
    const vocabulary = buildVocabulary([MONEY], [], {
      MONEY: { 'typescript+class-validator': { annotations: ['IsNumber'] } },
    });

    expect(vocabulary.get('MONEY')?.mappings['typescript+class-validator']?.annotations).toEqual([
      'IsNumber',
    ]);
  });

  // The copy matters: a refinement must not write into the definition the caller handed in.
  it('does not mutate the definition it was given', () => {
    buildVocabulary([MONEY], [], { MONEY: { python: { type: 'Decimal' } } });

    expect(MONEY.mappings.python).toBeUndefined();
  });
});

describe('resolveType', () => {
  const vocabulary = buildVocabulary([MONEY]);

  it('refuses a type no base table and no plugin provides', () => {
    expect(() => resolveType(vocabulary, 'CURRENCY', target())).toThrow(
      'Unknown data type "CURRENCY" — no base type and no plugin provides it',
    );
  });

  // Named in full so the message says which combination is missing, not just "no mapping".
  it('names language, framework and strategies when nothing matches', () => {
    const python = buildVocabulary([{ ...MONEY, mappings: { typescript: { type: 'Decimal' } } }]);

    expect(() =>
      resolveType(python, 'MONEY', { language: 'python', framework: 'fastapi', strategies: ['pydantic'] }),
    ).toThrow('Data type "MONEY" has no mapping for python+fastapi+pydantic');
  });

  it('leaves the strategy suffix off the message when there is none', () => {
    const python = buildVocabulary([{ ...MONEY, mappings: { typescript: { type: 'Decimal' } } }]);

    expect(() =>
      resolveType(python, 'MONEY', { language: 'python', framework: 'fastapi', strategies: [] }),
    ).toThrow('Data type "MONEY" has no mapping for python+fastapi');
  });

  // The chain is walked most specific first, and the first type expression wins; imports and
  // annotations from every matching selector are collected rather than replaced.
  it('collects imports and annotations across the whole selector chain', () => {
    const rich = buildVocabulary([
      {
        ...MONEY,
        mappings: {
          typescript: { type: 'Decimal', imports: ["import { Decimal } from 'decimal.js';"] },
          'typescript+class-validator': { annotations: ['IsNumber'] },
        },
      },
    ]);

    const resolved = resolveType(rich, 'MONEY', target('nestjs', 'class-validator'));

    expect(resolved.type).toBe('Decimal');
    expect(resolved.imports).toEqual(["import { Decimal } from 'decimal.js';"]);
    expect(resolved.annotations).toEqual(['IsNumber']);
  });

  it('keeps each import and annotation once', () => {
    const duplicated = buildVocabulary([
      {
        ...MONEY,
        mappings: {
          typescript: { type: 'Decimal', imports: ['import x;'], annotations: ['IsNumber'] },
          'typescript+class-validator': { imports: ['import x;'], annotations: ['IsNumber'] },
        },
      },
    ]);

    const resolved = resolveType(duplicated, 'MONEY', target('nestjs', 'class-validator'));

    expect(resolved.imports).toEqual(['import x;']);
    expect(resolved.annotations).toEqual(['IsNumber']);
  });
});

describe('resolveType with a base', () => {
  const REFINED: DataTypeDefinition = { ...MONEY, base: 'DOUBLE' };
  const python = { language: 'python', framework: 'fastapi', strategies: [] as string[] };

  it('uses the plugin mapping when the target has one', () => {
    const vocabulary = buildVocabulary(TYPESCRIPT_BASE, [REFINED]);

    expect(resolveType(vocabulary, 'MONEY', target()).type).toBe('Decimal');
  });

  it('degrades to the base form where the plugin has no mapping', () => {
    const vocabulary = buildVocabulary(
      [...TYPESCRIPT_BASE, { ...DOUBLE, mappings: { ...DOUBLE.mappings, python: { type: 'float' } } }],
      [REFINED],
    );

    expect(resolveType(vocabulary, 'MONEY', python).type).toBe('float');
  });

  it('keeps the plugin annotations next to the base type', () => {
    const vocabulary = buildVocabulary(
      [...TYPESCRIPT_BASE, { ...DOUBLE, mappings: { python: { type: 'float' } } }],
      [{ ...REFINED, mappings: { python: { annotations: ['positive'] } } }],
    );

    const resolved = resolveType(vocabulary, 'MONEY', python);

    expect(resolved.type).toBe('float');
    expect(resolved.annotations).toEqual(['positive']);
  });

  it('takes array and optional templates from the base unless the plugin sets its own', () => {
    const baseMapping = { type: 'float', arrayTemplate: 'List[{type}]', optionalTemplate: 'Optional[{type}]' };
    const vocabulary = buildVocabulary(
      [...TYPESCRIPT_BASE, { ...DOUBLE, mappings: { python: baseMapping } }],
      [
        { ...REFINED, mappings: {} },
        { ...REFINED, id: 'OWN', mappings: { python: { arrayTemplate: 'Seq[{type}]', optionalTemplate: 'Maybe[{type}]' } } },
      ],
    );

    expect(resolveType(vocabulary, 'MONEY', python)).toMatchObject({
      arrayTemplate: 'List[{type}]',
      optionalTemplate: 'Optional[{type}]',
    });
    expect(resolveType(vocabulary, 'OWN', python)).toMatchObject({
      arrayTemplate: 'Seq[{type}]',
      optionalTemplate: 'Maybe[{type}]',
    });
  });

  it('still fails when the base has no mapping either', () => {
    const vocabulary = buildVocabulary(TYPESCRIPT_BASE, [REFINED]);

    expect(() => resolveType(vocabulary, 'MONEY', python)).toThrow(
      'Data type "DOUBLE" has no mapping for python+fastapi',
    );
  });

  it('does not loop on a base that points back', () => {
    const loop = buildVocabulary([], [
      { ...MONEY, base: 'OTHER', mappings: {} },
      { ...MONEY, id: 'OTHER', base: 'MONEY', mappings: {} },
    ]);

    expect(() => resolveType(loop, 'MONEY', target())).toThrow('has no mapping');
  });
});

describe('declarationImports', () => {
  it('is empty when the style brings none and no field needs one', () => {
    expect(declarationImports({ ...spec, annotationImport: undefined }, [field()], TYPESCRIPT)).toEqual(
      [],
    );
  });

  it('carries the styles own imports through', () => {
    const withImport = { ...spec, imports: ["import { Decimal } from 'decimal.js';"] };

    expect(declarationImports({ ...withImport, annotationImport: undefined }, [], TYPESCRIPT)).toEqual([
      "import { Decimal } from 'decimal.js';",
    ]);
  });

  it('adds each field import once, in the order it first appeared', () => {
    const withImports = (imports: string[]) =>
      field({ resolved: { type: 'Decimal', imports, annotations: [] } });

    const statements = declarationImports(
      { ...spec, annotationImport: undefined },
      [withImports(['import a;', 'import b;']), withImports(['import b;', 'import c;'])],
      TYPESCRIPT,
    );

    expect(statements).toEqual(['import a;', 'import b;', 'import c;']);
  });

  // JSON sends a date as text: class-transformer's @Type turns it into a Date, imported from its own package.
  it('imports the class-transformer annotation of a DATE apart from the class-validator ones', () => {
    const resolved = resolveType(buildVocabulary(TYPESCRIPT_VOCABULARY, [], CLASS_VALIDATOR_TYPE_MAPPINGS), 'DATE', target('nestjs', 'class-validator'));
    expect(resolved.externalAnnotations).toEqual([{ name: 'Type', argument: '() => Date' }]);

    expect(declarationImports(spec, [field({ resolved })], TYPESCRIPT)).toEqual([
      "import { IsDate } from 'class-validator';",
      "import { Type } from 'class-transformer';",
    ]);
  });

  // The annotation import goes FIRST, because the collected names are only known after every
  // field has been walked -- it is unshifted rather than pushed.
  it('puts the collected annotation import in front', () => {
    const annotated = field({
      isArray: true,
      resolved: { type: 'Decimal', imports: ["import { Decimal } from 'decimal.js';"], annotations: ['IsNumber'] },
    });

    expect(declarationImports(spec, [annotated], TYPESCRIPT)).toEqual([
      "import { IsNumber, IsArray } from 'class-validator';",
      "import { Decimal } from 'decimal.js';",
    ]);
  });

  it('omits the annotation import when no field carries an annotation', () => {
    expect(declarationImports(spec, [field()], TYPESCRIPT)).toEqual([]);
  });
});

describe('declarationSegments', () => {
  // The generator resolves {TypeName}/{typeName} through genarajs' casing helpers, so the
  // renderer leaves them standing and this splits them back out.
  it('splits the two placeholders out of the surrounding text', () => {
    expect(declarationSegments('class {TypeName} { id: string }')).toEqual([
      { text: 'class ' },
      { placeholder: 'TypeName' },
      { text: ' { id: string }' },
    ]);
  });

  it('handles both placeholders and a trailing tail', () => {
    expect(declarationSegments('{typeName}Schema -> {TypeName}!')).toEqual([
      { placeholder: 'typeName' },
      { text: 'Schema -> ' },
      { placeholder: 'TypeName' },
      { text: '!' },
    ]);
  });

  it('returns one text segment when there is no placeholder', () => {
    expect(declarationSegments('plain')).toEqual([{ text: 'plain' }]);
  });

  it('returns nothing for an empty string', () => {
    expect(declarationSegments('')).toEqual([]);
  });

  it('leaves no empty text segment between two adjacent placeholders', () => {
    expect(declarationSegments('{TypeName}{typeName}')).toEqual([
      { placeholder: 'TypeName' },
      { placeholder: 'typeName' },
    ]);
  });
});
