import { describe, expect, it } from 'bun:test';
import { lintDeclaration, type ModelDeclarationSpec } from '../src/declaration/index.js';

const zod: ModelDeclarationSpec = {
  id: 'zod',
  strategy: 'zod',
  header: 'export const {typeName}Schema = z.object({',
  footer: '});\n\nexport type {TypeName} = z.infer<typeof {typeName}Schema>;',
  fieldLine: '  {name}: {type},',
  emptyBody: '',
  arrayTemplate: 'z.array({type})',
  optionalTemplate: '{type}.optional()',
  validation: 'schema',
  schemaExpression: '{typeName}Schema',
};

const classValidator: ModelDeclarationSpec = {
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
};

const messages = (spec: ModelDeclarationSpec) => lintDeclaration(spec).map((i) => `${i.severity}:${i.field}`);

describe('lintDeclaration', () => {
  it('passes the catalog shapes', () => {
    expect(lintDeclaration(zod)).toEqual([]);
    expect(lintDeclaration(classValidator)).toEqual([]);
  });

  it('flags a typo in a placeholder and says what the field knows', () => {
    const issues = lintDeclaration({ ...zod, fieldLine: '  {nmae}: {type},' });
    expect(issues.map((i) => i.field)).toEqual(['fieldLine', 'fieldLine']);
    expect(issues[0]?.message).toContain('{nmae}');
    expect(issues[0]?.message).toContain('{annotations}, {name}, {type}, {optional}');
    expect(issues[1]?.message).toContain('needs {name} and {type}');
  });

  it('flags a placeholder in the wrong field', () => {
    expect(messages({ ...zod, header: 'export const {name}Schema = z.object({' })).toEqual([
      'error:header',
    ]);
    expect(lintDeclaration({ ...zod, emptyBody: '{type}' })[0]?.message).not.toContain(';');
  });

  it('flags wrappers that drop the type', () => {
    expect(messages({ ...zod, arrayTemplate: 'z.array()' })).toEqual(['error:arrayTemplate']);
    expect(messages({ ...zod, optionalTemplate: 'optional' })).toEqual(['error:optionalTemplate']);
  });

  it('warns when the type name never appears', () => {
    expect(messages({ ...zod, header: 'export const Schema = z.object({', footer: '});' })).toEqual([
      'warning:header',
    ]);
  });

  it('warns about annotations in the middle of the line and without an import', () => {
    expect(messages({ ...classValidator, fieldLine: '  {annotations}{name}: {type};' })).toEqual([
      'warning:fieldLine',
    ]);
    const noImport = { ...classValidator };
    delete noImport.annotationImport;
    expect(messages(noImport)).toEqual(['warning:annotationImport']);
  });

  it('requires schemaExpression for schema validation', () => {
    const noExpression = { ...zod };
    delete noExpression.schemaExpression;
    expect(messages(noExpression)).toEqual(['error:schemaExpression']);
  });
});
