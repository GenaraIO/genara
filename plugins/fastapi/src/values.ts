import type { PluginManifestV2, ResolvedDataType } from '@genara-io/plugin-sdk';
import { formatPythonString, PYTHON, PYTHON_VOCABULARY, resolveFieldNaming } from '@genara-io/plugin-sdk/declaration';
import { planEnums } from './enums.js';
import type { RoutePlan } from './routes.js';
import { pickDeclaration } from './schemas.js';
import type { Spec } from './spec.js';

/** Something a call has to give: two of the same `type` have one Python type and mean the same in the model. */
export type Target = { name: string; type: string; isOptional: boolean; isNullable: boolean };

/** Something a method holds, with the code that reads it. */
export type Value = Target & { expression: string };

/** A field of a data type, `attribute` as its class names it. */
export type Field = Target & { attribute: string };

/** What the data types of an app look like in Python. */
export type Typing = {
  describeType(type: ResolvedDataType): string;
  /** The fields of a type that is made with one argument per field, or undefined for one that is a single value: a scalar, an enum, a type without fields. */
  listFields(type: ResolvedDataType): Field[] | undefined;
  readField(owner: string, type: ResolvedDataType, attribute: string): string;
};

// The formats that give a text or a date a Python type of its own; a style without Pydantic knows the first only.
const FORMATS: Record<string, string> = { date: 'date', uuid: 'UUID', url: 'AnyUrl' };

/** The type of a value for comparison: a predefined one is its Python type, any other one is itself. */
const describeType = ({ id, name, isPredefined }: Pick<ResolvedDataType, 'id' | 'name' | 'isPredefined'>): string =>
  (isPredefined ? PYTHON_VOCABULARY.find((entry) => entry.id === name.toUpperCase())?.mappings.python?.type : undefined) ?? `type:${id}`;

export function readTyping(spec: Spec, manifests: readonly PluginManifestV2[], parameterModels: ReadonlySet<string>): Typing {
  const enums = planEnums(spec);
  const pick = (id: string) => pickDeclaration(spec, id, manifests, parameterModels).declaration;
  return {
    describeType,
    listFields(type) {
      if (type.isPredefined || type.fields.length === 0) return undefined;
      const declaration = pick(type.id);
      if (declaration.kind === 'enum') return undefined;
      return type.fields.map(({ id, name, dataTypeId, isRequired, isArray }) => {
        const { isNullable, constraints } = spec.fields[id]!;
        const { name: typeName = '', isPredefined = false } = spec.dataTypes[dataTypeId] ?? {};
        const format = constraints?.format;
        const formatted = isPredefined && format !== undefined && (format === 'date' || declaration.validation === 'schema') ? FORMATS[format] : undefined;
        // A field with an enum is only like another one of that enum, although both are texts.
        const base = enums.has(id) ? `enum:${enums.get(id)!.className}` : (formatted ?? describeType({ id: dataTypeId, name: typeName, isPredefined }));
        return { name, attribute: resolveFieldNaming(declaration, name, PYTHON).attribute, type: isArray ? `${base}[]` : base, isOptional: !isRequired, isNullable: isNullable === true };
      });
    },
    readField: (owner, type, attribute) => (pick(type.id).id === 'typeddict' ? `${owner}[${formatPythonString(attribute)}]` : `${owner}.${attribute}`),
  };
}

const asRequired = (name: string, type: string): Target => ({ name, type, isOptional: false, isNullable: false });

/** What the parameters of an endpoint ask for, in their order; `parameter` is the name of each in the code. */
export const listRouteTargets = (typing: Typing, { endpoint, parameters }: Pick<RoutePlan, 'endpoint' | 'parameters'>): (Target & { parameter: string })[] =>
  parameters.map(({ name, slot, source }) => ({ parameter: name, ...asRequired(source ?? slot ?? name, slot === undefined ? 'str' : typing.describeType(endpoint.inputs[slot]!)) }));

/** The values a handler holds: its parameters, and the parts of the path where a data type holds them. */
export function listRouteValues(typing: Typing, plan: Pick<RoutePlan, 'endpoint' | 'parameters'>): Value[] {
  const { path } = plan.endpoint.inputs;
  const model = plan.parameters.find(({ slot }) => slot === 'path');
  const parts = path && model ? (typing.listFields(path) ?? []).map((field) => ({ ...field, expression: typing.readField(model.name, path, field.attribute) })) : [];
  return [...parts, ...listRouteTargets(typing, plan).map(({ parameter, ...target }) => ({ ...target, expression: parameter }))];
}

/** What a function takes or an event carries, as one value. */
export const describeWhole = (typing: Typing, name: string, type: ResolvedDataType): Target => asRequired(name, typing.describeType(type));

/**
 * The value for a target: the one of the same name and type, else the only one of exactly that type. Without one the target
 * is left out, so a type checker names it.
 */
export function pickValue(values: Value[], target: Target): string | undefined {
  const alike = values.filter((value) => value.type === target.type);
  const named = alike.find((value) => value.name === target.name && (target.isOptional || !value.isOptional) && (target.isNullable || !value.isNullable));
  const exact = alike.filter((value) => value.isOptional === target.isOptional && value.isNullable === target.isNullable);
  return (named ?? (exact.length === 1 ? exact[0] : undefined))?.expression;
}
