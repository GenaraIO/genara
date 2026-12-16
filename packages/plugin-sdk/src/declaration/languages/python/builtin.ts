import type { NameCase } from '../../core/name-case.js';
import type { ModelDeclarationSpec } from '../../core/render.js';

const enumStyle = (
  id: string,
  fieldLine: string,
  nameCase?: NameCase,
  valueCase?: NameCase,
  imports: string[] = ['from enum import Enum'],
): ModelDeclarationSpec => ({
  id,
  kind: 'enum',
  strategy: '',
  language: 'python',
  imports,
  header: 'class {TypeName}(Enum):',
  footer: '',
  fieldLine,
  emptyBody: '    pass',
  validation: 'none',
  ...(nameCase ? { nameCase } : {}),
  ...(valueCase ? { valueCase } : {}),
});

/** Shapes a Python project can produce without any validator plugin. */
export const PYTHON_BUILTINS: Record<string, ModelDeclarationSpec> = {
  dataclass: {
    id: 'dataclass',
    strategy: '',
    language: 'python',
    imports: ['from dataclasses import dataclass'],
    header: '@dataclass\nclass {TypeName}:',
    footer: '',
    fieldLine: '    {name}: {type}',
    // Python needs a statement in an empty body; a comment alone would not parse.
    emptyBody: '    pass',
    optionalTemplate: '{type} | None',
    nullableTemplate: '{type} | None',
    nullishTemplate: '{type} | None',
    validation: 'none',
  },
  typeddict: {
    id: 'typeddict',
    strategy: '',
    language: 'python',
    imports: ['from typing import TypedDict'],
    header: 'class {TypeName}(TypedDict):',
    footer: '',
    fieldLine: '    {name}: {type}',
    emptyBody: '    pass',
    optionalTemplate: '{type} | None',
    nullableTemplate: '{type} | None',
    nullishTemplate: '{type} | None',
    validation: 'none',
  },
  enum: enumStyle('enum', "    {name} = '{value}'"),
  // The same five spellings TypeScript offers, so a data type renders in every language of the project.
  'enum-constant': enumStyle('enum-constant', "    {name} = '{value}'", 'constant'),
  'enum-constant-lower': enumStyle('enum-constant-lower', "    {name} = '{value}'", 'constant', 'snake'),
  'enum-pascal': enumStyle('enum-pascal', "    {name} = '{value}'", 'pascal', 'snake'),
  // No value: `auto()` numbers the members, as TypeScript's numeric enum does.
  'enum-numeric': enumStyle('enum-numeric', '    {name} = auto()', 'constant', undefined, ['from enum import Enum, auto']),
};
