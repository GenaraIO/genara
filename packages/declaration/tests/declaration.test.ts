import { describe, expect, it } from 'bun:test';
import {
  builtinDeclaration,
  previewDeclaration,
  resolveDeclaration,
  type DeclarationContributor,
  type PreviewField,
  type PreviewStyleRef,
} from '../src/index.js';
import { CLASS_VALIDATOR_TYPE_MAPPINGS } from './fixtures/class-validator-type-mappings.js';

const ZOD: DeclarationContributor = {
  id: 'genara/zod',
  contributes: {
    typeMappings: {
      STRING: { 'typescript+zod': { type: 'z.string()' } },
      DATE: { 'typescript+zod': { type: 'z.date()' } },
      INTEGER: { 'typescript+zod': { type: 'z.number().int()' } },
    },
    declarationStyles: [{ id: 'zod' }],
    modelDeclaration: {
      id: 'zod',
      strategy: 'zod',
      header: 'export const {typeName}Schema = z.object({',
      footer: '});\n\nexport type {TypeName} = z.infer<typeof {typeName}Schema>;',
      fieldLine: '  {name}: {type},',
      emptyBody: '',
      arrayTemplate: 'z.array({type})',
      optionalTemplate: '{type}.optional()',
      validation: 'schema',
    },
  },
};

const CLASS_VALIDATOR: DeclarationContributor = {
  id: 'genara/class-validator',
  contributes: {
    typeMappings: CLASS_VALIDATOR_TYPE_MAPPINGS,
    declarationStyles: [{ id: 'class-validator' }],
    modelDeclaration: {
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
      validation: 'class-validator',
    },
  },
};

const EXTENDED_TYPES: DeclarationContributor = {
  id: 'genara/extended-types',
  contributes: {
    dataTypes: [
      {
        id: 'MONEY',
        label: 'Money',
        semantics: 'number',
        mappings: {
          typescript: { type: 'Decimal', imports: ["import { Decimal } from 'decimal.js';"] },
          'typescript+class-validator': { annotations: ['IsNumber'] },
        },
      },
    ],
  },
};

const field = (overrides: Partial<PreviewField> = {}): PreviewField => ({
  name: 'title',
  type: 'string',
  isRequired: true,
  isArray: false,
  ...overrides,
});

const render = (
  contributors: DeclarationContributor[],
  ref: PreviewStyleRef,
  fields: PreviewField[],
  name = 'Customer',
  language?: string,
): string => {
  const code = previewDeclaration({ ref, contributors, name, fields, language });
  if (code === undefined) throw new Error('no declaration');
  return code;
};

describe('renderModelDeclaration', () => {
  it('renders a zod schema from the manifest, without a preview twin', () => {
    const output = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [
      field({ name: 'name' }),
      field({ name: 'tags', isArray: true }),
      field({ name: 'bornOn', type: 'date', isRequired: false }),
    ]);

    expect(output).toBe(
      [
        'export const customerSchema = z.object({',
        '  name: z.string(),',
        '  tags: z.array(z.string()),',
        '  bornOn: z.date().optional(),',
        '});',
        '',
        'export type Customer = z.infer<typeof customerSchema>;',
      ].join('\n'),
    );
  });

  it('writes class-validator decorators the way the generator does — with @ and parentheses', () => {
    const output = render(
      [CLASS_VALIDATOR],
      { kind: 'plugin', pluginId: 'genara/class-validator', style: 'class-validator' },
      [field({ name: 'name' })],
    );

    expect(output).toContain('  @IsString()\n  name: string;');
  });

  it('carries the annotations the class-validator plugin maps for date, integer and arrays', () => {
    const output = render(
      [CLASS_VALIDATOR],
      { kind: 'plugin', pluginId: 'genara/class-validator', style: 'class-validator' },
      [
        field({ name: 'bornOn', type: 'date', isRequired: false }),
        field({ name: 'sizes', type: 'integer', isArray: true }),
      ],
    );

    // JSON sends the date as text: class-transformer turns it into a Date before @IsDate() checks it.
    expect(output).toContain('  @Type(() => Date)\n  @IsDate()\n  @IsOptional()\n  bornOn?: Date;');
    expect(output).toContain('  @IsInt({ each: true })\n  @IsArray()\n  sizes: number[];');
  });

  it('takes field types in the frontend spelling and in the spec spelling', () => {
    const lower = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [
      field({ type: 'integer' }),
    ]);
    const upper = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [
      field({ type: 'INTEGER' }),
    ]);

    expect(lower).toContain('title: z.number().int(),');
    expect(upper).toBe(lower);
  });

  it('resolves a plugin-contributed type through the same selector chain as the generator', () => {
    const output = render(
      [CLASS_VALIDATOR, EXTENDED_TYPES],
      { kind: 'plugin', pluginId: 'genara/class-validator', style: 'class-validator' },
      [field({ name: 'price', type: 'money' })],
    );

    expect(output).toContain('  @IsNumber()\n  price: Decimal;');
  });

  it('renders a type no plugin knows as the project-defined type it is', () => {
    const output = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [
      field({ name: 'address', type: 'Address' }),
    ]);

    expect(output).toContain('  address: Address,');
  });

  it('renders an enum as a string enum, one member per field', () => {
    const output = render([], { kind: 'builtin', style: 'enum' }, [
      field({ name: 'Admin' }),
      field({ name: 'Member' }),
    ], 'Role');

    expect(output).toBe(
      ["export enum Role {", "  Admin = 'Admin',", "  Member = 'Member',", '}'].join('\n'),
    );
  });

  it('keeps the placeholder body while an enum has no members', () => {
    expect(render([], { kind: 'builtin', style: 'enum' }, [], 'Role')).toBe(
      ['export enum Role {', '  // add values...', '}'].join('\n'),
    );
  });

  it('renders the built-in styles from the same table the template uses', () => {
    const fields = [field({ name: 'name' }), field({ name: 'bornOn', type: 'date', isRequired: false })];

    expect(render([], { kind: 'builtin', style: 'interface' }, fields)).toBe(
      ['export interface Customer {', '  name: string;', '  bornOn?: Date;', '}'].join('\n'),
    );
    expect(render([], { kind: 'builtin', style: 'type' }, fields)).toBe(
      ['export type Customer = {', '  name: string;', '  bornOn?: Date;', '};'].join('\n'),
    );
  });

  it('falls back to the placeholder names while the type is still unnamed', () => {
    const output = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [], '   ');

    expect(output).toContain('export const typeNameSchema');
    expect(output).toContain('export type TypeName');
  });

  it('skips fields that have no name yet', () => {
    const output = render([ZOD], { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [
      field({ name: '  ' }),
    ]);

    expect(output).not.toContain(':');
  });
});

describe('reserved words', () => {
  it('leaves a keyword alone where TypeScript accepts it, and escapes where it does not', () => {
    // Measured: `interface A { class: string }` compiles, `interface class {}` is TS2427.
    const output = render([], { kind: 'builtin', style: 'interface' }, [field({ name: 'class' })]);
    expect(output).toContain('  class: string;');

    const named = render([], { kind: 'builtin', style: 'interface' }, [], 'class');
    expect(named).toContain('export interface class_ {');
  });

  it('escapes a python keyword in both positions, PEP 8 style', () => {
    const output = render(
      [],
      { kind: 'builtin', style: 'dataclass' },
      [field({ name: 'class' }), field({ name: 'import' }), field({ name: 'email' })],
      'lambda',
      'python',
    );

    expect(output).toContain('class lambda_:');
    expect(output).toContain('    class_: str');
    expect(output).toContain('    import_: str');
    // Only the clashes move; everything else keeps the name the author gave it.
    expect(output).toContain('    email: str');
  });
});

describe('resolveDeclaration', () => {
  it('has nothing for a style whose plugin is gone, or which the plugin dropped', () => {
    const ref = { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' } as const;

    expect(resolveDeclaration(ref, [])).toBeUndefined();
    expect(resolveDeclaration({ ...ref, style: 'valibot' }, [ZOD])).toBeUndefined();
    expect(resolveDeclaration(ref, [ZOD])?.spec.id).toBe('zod');
  });

  it('renders a plugin declaration with the profile of the language it names', () => {
    const typescript = resolveDeclaration(
      { kind: 'plugin', pluginId: 'genara/zod', style: 'zod' },
      [ZOD],
    );
    expect(typescript?.profile.id).toBe('typescript');
  });

  it('keeps the built-ins of each language to itself', () => {
    expect(builtinDeclaration('interface')?.id).toBe('interface');
    expect(builtinDeclaration('interface', 'python')).toBeUndefined();
    expect(builtinDeclaration('dataclass', 'python')?.id).toBe('dataclass');
    expect(builtinDeclaration('dataclass')).toBeUndefined();
  });
});

describe('python', () => {
  const PYDANTIC: DeclarationContributor = {
    id: 'acme/pydantic',
    contributes: {
      typeMappings: {
        STRING: { 'python+pydantic': { type: 'str' } },
        DATE: {
          'python+pydantic': { type: 'datetime', imports: ['from datetime import datetime'] },
        },
      },
      declarationStyles: [{ id: 'pydantic' }],
      modelDeclaration: {
        id: 'pydantic',
        strategy: 'pydantic',
        language: 'python',
        imports: ['from pydantic import BaseModel'],
        header: 'class {TypeName}(BaseModel):',
        footer: '',
        fieldLine: '    {name}: {type}',
        emptyBody: '    pass',
        optionalTemplate: '{type} | None',
        validation: 'schema',
      },
    },
  };

  const fields = [
    field({ name: 'email' }),
    field({ name: 'tags', isArray: true }),
    field({ name: 'born_on', type: 'date', isRequired: false }),
  ];

  it('renders a built-in dataclass with python indentation and list syntax', () => {
    const output = render([], { kind: 'builtin', style: 'dataclass' }, fields, 'Customer', 'python');

    expect(output).toBe(
      [
        '@dataclass',
        'class Customer:',
        '    email: str',
        '    tags: list[str]',
        '    born_on: datetime | None',
      ].join('\n'),
    );
  });

  it('renders a plugin declaration that names python, without being told the language', () => {
    const output = render(
      [PYDANTIC],
      { kind: 'plugin', pluginId: 'acme/pydantic', style: 'pydantic' },
      fields,
      'Customer',
    );

    expect(output).toBe(
      [
        'class Customer(BaseModel):',
        '    email: str',
        '    tags: list[str]',
        '    born_on: datetime | None',
      ].join('\n'),
    );
  });

  it('writes an enum the python way, with a class and four spaces', () => {
    const output = render(
      [],
      { kind: 'builtin', style: 'enum' },
      [field({ name: 'ADMIN' }), field({ name: 'MEMBER' })],
      'Role',
      'python',
    );

    expect(output).toBe(
      ['class Role(Enum):', "    ADMIN = 'ADMIN'", "    MEMBER = 'MEMBER'"].join('\n'),
    );
  });

  it('resolves the same spec type ids to python expressions', () => {
    const output = render(
      [],
      { kind: 'builtin', style: 'typeddict' },
      [
        field({ name: 'count', type: 'integer' }),
        field({ name: 'ratio', type: 'double' }),
        field({ name: 'payload', type: 'unknown' }),
      ],
      'Row',
      'python',
    );

    expect(output).toContain('    count: int');
    expect(output).toContain('    ratio: float');
    expect(output).toContain('    payload: Any');
  });
});
