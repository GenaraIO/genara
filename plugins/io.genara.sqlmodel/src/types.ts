/** The one table. typeMappings and the reading direction both derive from it. */
export const SQLMODEL_TYPES = {
  STRING: 'str',
  NUMBER: 'float',
  BOOLEAN: 'bool',
  DATE: 'datetime',
  BIGINT: 'int',
  UNKNOWN: 'Any',
  INTEGER: 'int',
  DOUBLE: 'float',
} as const;

export type SpecTypeId = keyof typeof SQLMODEL_TYPES;

/** What a rendered type needs beside its name. Only two of the eight bring an import. */
export const IMPORTS_BY_TYPE: Partial<Record<SpecTypeId, string[]>> = {
  DATE: ['from datetime import datetime'],
  UNKNOWN: ['from typing import Any'],
};

export const REQUIREMENT = 'sqlmodel>=0.0.22,<1';

/** The model_config of an aliased field needs validate_by_name and serialize_by_alias, new in pydantic 2.11. */
export const PYDANTIC_REQUIREMENT = 'pydantic>=2.11,<3';

/** EmailStr validates through this package; neither SQLModel nor pydantic installs it. */
export const EMAIL_REQUIREMENT = 'email-validator>=2,<3';

/** A format is a pydantic type in SQLModel too, the same three io.genara.pydantic writes. */
export const SQLMODEL_FORMATS = {
  'format:email': { type: 'EmailStr', imports: ['from pydantic import EmailStr'] },
  'format:uuid': { type: 'UUID', imports: ['from uuid import UUID'] },
  'format:url': { type: 'AnyUrl', imports: ['from pydantic import AnyUrl'] },
};

export const STYLE = 'sqlmodel';

export const LANGUAGE = 'python';

export const SELECTOR = `${LANGUAGE}+${STYLE}`;

export const IMPORTS = ['from sqlmodel import SQLModel'];

/** Placeholders: {TypeName}/{typeName} in header and footer, {name}/{type} in fieldLine. */
export const SHAPE = {
  // No `table=True`: a data type is a schema. A table needs a primary key and a column type for
  // every list, which this one-line field template cannot give (GENA-144).
  header: 'class {TypeName}(SQLModel):',
  footer: '',
  fieldLine: '    {name}: {type}',
  emptyBody: '    pass',
  arrayTemplate: 'list[{type}]',
  optionalTemplate: '{type} | None = None',
  nullableTemplate: '{type} | None',
  nullishTemplate: '{type} | None = None',
  // The same alias io.genara.pydantic writes; SQLModel takes pydantic's Field inside Annotated (measured on 0.0.22 and 0.0.50).
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import ConfigDict, Field'],
  aliasConfig: '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
} as const;
