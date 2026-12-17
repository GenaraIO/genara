/** The one table. typeMappings and the reading direction both derive from it. */
export const PYDANTIC_TYPES = {
  STRING: 'str',
  NUMBER: 'float',
  BOOLEAN: 'bool',
  DATE: 'datetime',
  BIGINT: 'int',
  UNKNOWN: 'Any',
  INTEGER: 'int',
  DOUBLE: 'float',
} as const;

export type SpecTypeId = keyof typeof PYDANTIC_TYPES;

/** What a rendered type needs beside its name. Only two of the eight bring an import. */
export const IMPORTS_BY_TYPE: Partial<Record<SpecTypeId, readonly string[]>> = {
  DATE: ['from datetime import datetime'],
  UNKNOWN: ['from typing import Any'],
};

// 2.11 brings validate_by_name and serialize_by_alias, which an aliased field's model_config sets.
export const REQUIREMENT = 'pydantic>=2.11,<3';

/** EmailStr validates through this package; pydantic does not install it itself. */
export const EMAIL_REQUIREMENT = 'email-validator>=2,<3';

const ANNOTATED = ['from typing import Annotated', 'from pydantic import Field'];
const field = (keyword: string) => ({ check: `${keyword}={value}`, imports: ANNOTATED });

/** Field constraints as `Field(...)` keywords; a format is a pydantic type. No unique-items check. */
export const PYDANTIC_CONSTRAINTS = {
  minLength: field('min_length'),
  maxLength: field('max_length'),
  pattern: field('pattern'),
  'format:email': { type: 'EmailStr', imports: ['from pydantic import EmailStr'] },
  'format:uuid': { type: 'UUID', imports: ['from uuid import UUID'] },
  'format:url': { type: 'AnyUrl', imports: ['from pydantic import AnyUrl'] },
  minimum: field('ge'),
  maximum: field('le'),
  exclusiveMinimum: field('gt'),
  exclusiveMaximum: field('lt'),
  multipleOf: field('multiple_of'),
  minItems: field('min_length'),
  maxItems: field('max_length'),
};

export const STYLE = 'pydantic';

export const LANGUAGE = 'python';

export const SELECTOR = `${LANGUAGE}+${STYLE}`;

export const IMPORTS = ['from pydantic import BaseModel'];

/** Placeholders: {TypeName}/{typeName} in header and footer, {name}/{type} in fieldLine. */
export const SHAPE = {
  header: 'class {TypeName}(BaseModel):',
  footer: '',
  fieldLine: '    {name}: {type}',
  emptyBody: '    pass',
  arrayTemplate: 'list[{type}]',
  optionalTemplate: '{type} | None = None',
  // Required but nullable has no default; an optional field already takes None.
  nullableTemplate: '{type} | None',
  nullishTemplate: '{type} | None = None',
  constraintTemplate: 'Annotated[{type}, Field({checks})]',
  // A renamed field keeps its spec name on the wire: read by alias or name, written by alias.
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import ConfigDict, Field'],
  aliasConfig: '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
} as const;
