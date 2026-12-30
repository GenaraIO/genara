/** `extra` of a single validation is new in pydantic 2.12. */
export const KNOWN_FIELDS_REQUIREMENT = 'pydantic>=2.12,<3';

// A class in the style of genara/sqlmodel, `class Item(SQLModel):`, at the start of a line.
const SQLMODEL_CLASS = /^class \w+\(SQLModel\):$/m;

const PLAIN = {
  imports: `from typing import Any

from pydantic import GetCoreSchemaHandler, TypeAdapter
from pydantic_core import CoreSchema, core_schema
`,
  functions: '',
  validator: 'TypeAdapter(source)',
};

// SQLModel hands its data to an __init__ of its own, and what a request forbids is lost on the way. Building the validator
// without it needs the classes to look unfinished for a moment: pydantic puts in the validator of a finished one as it is.
const SQLMODEL = {
  imports: `from typing import Any

from pydantic import GetCoreSchemaHandler, TypeAdapter
from pydantic_core import CoreSchema, SchemaValidator, core_schema
`,
  functions: `

def _copy_without_init(schema: Any, models: set[Any]) -> Any:
    """Copies a schema without the __init__ of its models, and collects their classes."""
    if isinstance(schema, dict):
        if schema.get("type") == "model":
            models.add(schema["cls"])
        return {key: _copy_without_init(value, models) for key, value in schema.items() if key != "custom_init"}
    if isinstance(schema, list | tuple):
        return type(schema)(_copy_without_init(value, models) for value in schema)
    return schema


def _build_validator(source: Any) -> SchemaValidator:
    """The __init__ of a SQLModel never hears that other fields are forbidden, so this validator goes without it."""
    models: set[Any] = set()
    schema = _copy_without_init(TypeAdapter(source).core_schema, models)
    finished = [model for model in models if model.__pydantic_complete__]
    try:
        # Pydantic would take the validator a finished class already has, and that one calls the __init__.
        for model in finished:
            model.__pydantic_complete__ = False
        return SchemaValidator(schema)
    finally:
        for model in finished:
            model.__pydantic_complete__ = True
`,
  validator: '_build_validator(source)',
};

/** `app/known_fields.py`. The models themselves cannot forbid: they also read headers, events and the answers of other services. */
export function renderKnownFields(schemas: string): string {
  const { imports, functions, validator } = SQLMODEL_CLASS.test(schemas) ? SQLMODEL : PLAIN;
  return `"""Refuses fields of a request that its data type does not have."""

${imports}${functions}

class KnownFields:
    """Put behind the type of a parameter: a field nobody knows answers 422, also inside other fields.

    The data types stay open on their own, since an answer of another service or an event may hold more.
    """

    def __get_pydantic_core_schema__(self, source: Any, handler: GetCoreSchemaHandler) -> CoreSchema:
        validator = ${validator}

        def validate(value: Any, _: Any) -> Any:
            return validator.validate_python(value, extra="forbid")

        return core_schema.no_info_wrap_validator_function(validate, handler(source))
`;
}
