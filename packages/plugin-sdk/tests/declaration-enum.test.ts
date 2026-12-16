import { describe, expect, it } from 'bun:test';
import {
  applyCase,
  declarationImports,
  PYTHON,
  PYTHON_BUILTINS,
  renderDeclaration,
  splitWords,
  TYPESCRIPT,
  TYPESCRIPT_BUILTINS,
  type DeclarationField,
  type ModelDeclarationSpec,
} from '../src/declaration/index.js';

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
  enumAnnotation: 'IsEnum',
};

const status = (isEnum: boolean): DeclarationField => ({
  name: 'status',
  isArray: true,
  isRequired: false,
  resolved: { type: 'InvoiceStatus', imports: ["import { InvoiceStatus } from './invoice-status.dto';"], annotations: [], isEnum },
});

describe('enum fields', () => {
  it('validate against the enum they name, with the annotation imported', () => {
    expect(renderDeclaration(CLASS_VALIDATOR, [status(true)], TYPESCRIPT)).toBe(
      'export class {TypeName} {\n  @IsEnum(InvoiceStatus)\n  @IsArray()\n  @IsOptional()\n  status?: InvoiceStatus[];\n}',
    );
    expect(declarationImports(CLASS_VALIDATOR, [status(true)], TYPESCRIPT)[0]).toBe(
      "import { IsEnum, IsArray, IsOptional } from 'class-validator';",
    );
  });

  it('leave a field of another project type alone', () => {
    expect(renderDeclaration(CLASS_VALIDATOR, [status(false)], TYPESCRIPT)).not.toContain('IsEnum');
  });

  it('get nothing from a style without an enum annotation', () => {
    const plain: ModelDeclarationSpec = { ...CLASS_VALIDATOR, enumAnnotation: undefined };
    expect(renderDeclaration(plain, [status(true)], TYPESCRIPT)).not.toContain('IsEnum');
  });

  it('use the call form of the language profile', () => {
    expect(PYTHON.annotationCallLine.replace('{name}', 'validator').replace('{argument}', 'Status')).toBe('@validator(Status)');
  });
});

describe('enum notations', () => {
  const members: DeclarationField[] = ['successful', 'last login', "it's"].map((name) => ({
    name,
    isArray: false,
    isRequired: true,
    resolved: { type: 'string', imports: [], annotations: [] },
  }));
  const body = (id: string) => renderDeclaration(TYPESCRIPT_BUILTINS[id]!, members, TYPESCRIPT).split('\n').slice(1, -1);

  it('writes each spelling a TypeScript project uses', () => {
    expect(body('enum')).toEqual(["  successful = 'successful',", "  'last login' = 'last login',", "  'it\\'s' = 'it\\'s',"]);
    expect(body('enum-constant')).toEqual(["  SUCCESSFUL = 'SUCCESSFUL',", "  LAST_LOGIN = 'LAST_LOGIN',", "  'IT\\'S' = 'IT\\'S',"]);
    expect(body('enum-constant-lower')).toEqual(["  SUCCESSFUL = 'successful',", "  LAST_LOGIN = 'last_login',", "  'IT\\'S' = 'it\\'s',"]);
    expect(body('enum-pascal')).toEqual(["  Successful = 'successful',", "  LastLogin = 'last_login',", "  'It\\'s' = 'it\\'s',"]);
    expect(body('enum-numeric')).toEqual(['  SUCCESSFUL,', '  LAST_LOGIN,', "  'IT\\'S',"]);
  });

  it('marks every enum style as one', () => {
    expect(Object.values(TYPESCRIPT_BUILTINS).filter((spec) => spec.kind === 'enum').map((spec) => spec.id)).toEqual([
      'enum',
      'enum-constant',
      'enum-constant-lower',
      'enum-pascal',
      'enum-numeric',
    ]);
  });
});

describe('enum notations in Python', () => {
  const members: DeclarationField[] = ['successful', 'last login', 'class', '2fa'].map((name) => ({
    name,
    isArray: false,
    isRequired: true,
    resolved: { type: 'str', imports: [], annotations: [] },
  }));
  const body = (id: string) => renderDeclaration(PYTHON_BUILTINS[id]!, members, PYTHON).split('\n').slice(1);

  it('offers the same five spellings as TypeScript', () => {
    const ids = (builtins: Record<string, ModelDeclarationSpec>) =>
      Object.values(builtins).filter((spec) => spec.kind === 'enum').map((spec) => spec.id);
    expect(ids(PYTHON_BUILTINS)).toEqual(ids(TYPESCRIPT_BUILTINS));
  });

  it('makes each member an identifier and keeps the text in the value', () => {
    expect(body('enum')).toEqual(["    successful = 'successful'", "    last_login = 'last login'", "    class_ = 'class'", "    _2fa = '2fa'"]);
    expect(body('enum-constant-lower')).toEqual([
      "    SUCCESSFUL = 'successful'",
      "    LAST_LOGIN = 'last_login'",
      "    CLASS = 'class'",
      "    _2FA = '2fa'",
    ]);
    expect(body('enum-pascal')).toEqual(["    Successful = 'successful'", "    LastLogin = 'last_login'", "    Class = 'class'", "    _2fa = '2fa'"]);
  });

  it('numbers the members with auto() and imports it', () => {
    expect(body('enum-numeric')).toEqual(['    SUCCESSFUL = auto()', '    LAST_LOGIN = auto()', '    CLASS = auto()', '    _2FA = auto()']);
    expect(declarationImports(PYTHON_BUILTINS['enum-numeric']!, members, PYTHON)).toEqual(['from enum import Enum, auto']);
  });

  it('leaves a field name of another style alone', () => {
    expect(renderDeclaration(PYTHON_BUILTINS.dataclass!, members.slice(1, 2), PYTHON)).toContain('    last login: str');
  });
});

describe('applyCase', () => {
  it('splits camel case, spaces, dashes and underscores into words', () => {
    expect(splitWords('lastLogin-at_utc time')).toEqual(['last', 'Login', 'at', 'utc', 'time']);
  });

  it('keeps a name without words as it is', () => {
    expect(applyCase('---', 'constant')).toBe('---');
    expect(applyCase('lastLogin')).toBe('lastLogin');
  });
});
