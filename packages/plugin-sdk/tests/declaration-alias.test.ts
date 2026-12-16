import { describe, expect, it } from 'bun:test';
import {
  buildVocabulary,
  declarationImports,
  lintDeclaration,
  PYTHON,
  PYTHON_VOCABULARY,
  renderModelDeclaration,
  resolveType,
  TYPESCRIPT,
  type ModelDeclarationSpec,
  type PreviewField,
} from '../src/declaration/index.js';
import { parseManifestV2 } from '../src/manifest.js';

const PYDANTIC: ModelDeclarationSpec = {
  id: 'pydantic',
  strategy: '',
  language: 'python',
  imports: ['from pydantic import BaseModel'],
  header: 'class {TypeName}(BaseModel):',
  footer: '',
  fieldLine: '    {name}: {type}',
  emptyBody: '    pass',
  arrayTemplate: 'list[{type}]',
  optionalTemplate: '{type} | None = None',
  constraintTemplate: 'Annotated[{type}, Field({checks})]',
  validation: 'schema',
  schemaExpression: '{TypeName}',
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import Field'],
};

const vocabulary = buildVocabulary(PYTHON_VOCABULARY);
const field = (name: string, over: Partial<PreviewField> = {}): PreviewField => ({ name, type: 'STRING', isArray: false, isRequired: true, ...over });

describe('aliasTemplate', () => {
  it('renames a field named like a builtin type and wraps its whole type, the default after it', () => {
    const fields = [field('str', { isRequired: false }), field('list', { type: 'INTEGER', isArray: true }), field('dict', { isArray: true, isRequired: false }), field('note')];
    expect(renderModelDeclaration(PYDANTIC, 'Line', fields, vocabulary, PYTHON)).toBe(
      [
        'class Line(BaseModel):',
        '    str_: Annotated[str | None, Field(alias="str")] = None',
        '    list_: Annotated[list[int], Field(alias="list")]',
        '    dict_: Annotated[list[str] | None, Field(alias="dict")] = None',
        '    note: str',
      ].join('\n'),
    );
  });

  it('aliases a keyword the language renames, keeps every other field and an enum member as before', () => {
    expect(renderModelDeclaration(PYDANTIC, 'Line', [field('class', { isRequired: false }), field('id')], vocabulary, PYTHON)).toBe(
      'class Line(BaseModel):\n    class_: Annotated[str | None, Field(alias="class")] = None\n    id: str',
    );
    const enumStyle: ModelDeclarationSpec = { ...PYTHON.builtins.enum!, aliasTemplate: PYDANTIC.aliasTemplate! };
    expect(renderModelDeclaration(enumStyle, 'Kind', [field('str')], vocabulary, PYTHON)).not.toContain('alias');
  });

  it('keeps the name without an aliasTemplate, and without a rename rule in the profile', () => {
    const plain: ModelDeclarationSpec = { ...PYDANTIC, aliasTemplate: undefined };
    expect(renderModelDeclaration(plain, 'Line', [field('str')], vocabulary, PYTHON)).toBe('class Line(BaseModel):\n    str: str');
    const noRule = { ...PYTHON, renameShadowingProperty: undefined };
    expect(renderModelDeclaration(PYDANTIC, 'Line', [field('str')], vocabulary, noRule)).toBe('class Line(BaseModel):\n    str: str');
  });

  it('wraps an optional template without a default as a whole', () => {
    const style: ModelDeclarationSpec = { ...PYDANTIC, optionalTemplate: 'Optional[{type}]' };
    expect(renderModelDeclaration(style, 'Line', [field('str', { isRequired: false })], vocabulary, PYTHON)).toContain(
      '    str_: Annotated[Optional[str], Field(alias="str")]',
    );
    const bare: ModelDeclarationSpec = { ...PYDANTIC, optionalTemplate: undefined };
    expect(renderModelDeclaration(bare, 'Line', [field('str', { isRequired: false })], vocabulary, PYTHON)).toContain('    str_: Annotated[str, Field(alias="str")]');
  });

  it('imports what the alias needs only when a field is aliased', () => {
    const resolved = resolveType(vocabulary, 'STRING', PYTHON.target());
    const declared = (name: string) => [{ name, isArray: false, isRequired: true, resolved }];
    expect(declarationImports(PYDANTIC, declared('str'), PYTHON)).toEqual(['from pydantic import BaseModel', 'from typing import Annotated', 'from pydantic import Field']);
    expect(declarationImports(PYDANTIC, declared('note'), PYTHON)).toEqual(['from pydantic import BaseModel']);
    const noImports: ModelDeclarationSpec = { ...PYDANTIC, aliasImports: undefined };
    expect(declarationImports(noImports, declared('str'), PYTHON)).toEqual(['from pydantic import BaseModel']);
  });

  it('is linted for its placeholders and accepted in a manifest', () => {
    expect(lintDeclaration({ ...PYDANTIC, aliasTemplate: 'Field(alias={alias})' })).toContainEqual({
      field: 'aliasTemplate',
      severity: 'error',
      message: 'aliasTemplate needs {type} and {alias}',
    });
    expect(lintDeclaration({ ...PYDANTIC, aliasTemplate: '{type} {nope} {alias}' }).map((issue) => issue.message)).toContainEqual(
      '{nope} is not a placeholder and will be rendered literally; aliasTemplate knows {type}, {alias}',
    );
    expect(lintDeclaration(PYDANTIC)).toEqual([]);
    const manifest = {
      manifestVersion: 2,
      id: 'genara/example',
      version: '1.0.0',
      displayName: 'Example',
      description: 'x',
      vendor: 'x',
      category: 'validation',
      engines: { genara: '^2.3.0', spec: '^9.0.0' },
      main: 'src/apply.ts',
      target: 'service',
      contributes: { modelDeclaration: PYDANTIC },
    };
    const parsed = parseManifestV2(manifest);
    expect(parsed.ok ? parsed.manifest.contributes.modelDeclaration?.aliasTemplate : parsed.errors).toBe(PYDANTIC.aliasTemplate);
  });
});

describe('stringLiteral', () => {
  it('writes a string literal each language reads back', () => {
    expect(PYTHON.stringLiteral('say "hi"')).toBe(`'say "hi"'`);
    expect(TYPESCRIPT.stringLiteral(`it's \\`)).toBe(`'it\\'s \\\\'`);
  });
});
