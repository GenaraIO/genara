import { describe, expect, it } from 'bun:test';
import { defineDeclaration, lintDeclaration } from '../src/declaration/index.js';

// The assertions that matter here are compile-time: `bun run typecheck` fails when an expected
// error below stops being one, or a valid shape becomes an error.

const zod = defineDeclaration({
  header: 'export const {typeName}Schema = z.object({',
  footer: '});\n\nexport type {TypeName} = z.infer<typeof {typeName}Schema>;',
  fieldLine: '  {name}: {type},',
  emptyBody: '',
  arrayTemplate: 'z.array({type})',
  optionalTemplate: '{type}.optional()',
});

const classValidator = defineDeclaration({
  id: 'class-validator',
  strategy: 'class-validator',
  header: 'export class {TypeName} {',
  footer: '}',
  fieldLine: '{annotations}  {name}{optional}: {type};',
  emptyBody: '',
  imports: ["import { Type } from 'class-transformer';"],
  annotationImport: 'class-validator',
  validation: 'class-validator',
});

describe('defineDeclaration', () => {
  it('returns the shape unchanged, literal types kept', () => {
    const header: 'export const {typeName}Schema = z.object({' = zod.header;
    expect(header).toBe(zod.header);
    expect(classValidator.imports).toEqual(["import { Type } from 'class-transformer';"]);
  });

  it('accepts braces that hold code, not a name', () => {
    const shape = defineDeclaration({ header: 'const {typeName} = z.object({ a: z.string() });' });
    expect(shape.header).toContain('{ a: ');
  });

  it('rejects what lintDeclaration rejects, at compile time', () => {
    const shapes = [
      // @ts-expect-error {nmae} is not a placeholder in fieldLine
      defineDeclaration({ fieldLine: '  {nmae}: {type},' }),
      // @ts-expect-error fieldLine needs {name}
      defineDeclaration({ fieldLine: '  id: {type},' }),
      // @ts-expect-error {name} is not a placeholder in header
      defineDeclaration({ header: 'export const {name}Schema = z.object({' }),
      // @ts-expect-error arrayTemplate needs {type}
      defineDeclaration({ arrayTemplate: 'z.array()' }),
      // @ts-expect-error emptyBody resolves no placeholder
      defineDeclaration({ emptyBody: '{type}' }),
      // @ts-expect-error unknown key
      defineDeclaration({ fieldLien: '  {name}: {type},' }),
      // @ts-expect-error validation is an enum
      defineDeclaration({ validation: 'zod' }),
    ];
    expect(shapes).toHaveLength(7);
  });

  it('agrees with lintDeclaration on a full shape', () => {
    expect(lintDeclaration({ id: 'zod', strategy: 'zod', ...zod })).toEqual([]);
    expect(lintDeclaration(classValidator)).toEqual([]);
  });
});
