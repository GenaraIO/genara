import { type PluginContext, resolveDataType, type ResolvedDataType, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { TYPES } from '../readme.js';
import { listParameters } from '../template/controller.js';

type Spec = PluginContext['specData'];

/** Something a call has to give: two of the same `type` have one TypeScript type and mean the same in the model. */
export type Target = { name: string; type: string; isOptional: boolean; isNullable: boolean };

/** Something a method holds, with the code that reads it. */
export type Value = Target & { expression: string };

/** The type of a value for comparison: a predefined one is its TypeScript type, any other one is itself. */
export const describeType = ({ id, name, isPredefined }: Pick<ResolvedDataType, 'id' | 'name' | 'isPredefined'>): string => (isPredefined ? (TYPES[name.toUpperCase()] ?? `type:${id}`) : `type:${id}`);

/** The name of a field in the class of its data type: `constructor` is `constructor_` there. */
export const nameProperty = (field: string): string => TYPESCRIPT.renameProperty?.(field) ?? field;

/** The fields of a data type; one with an enum is only like another one of that enum, although both are texts. */
export const describeFields = (spec: Spec, type: ResolvedDataType): Target[] =>
  type.fields.map(({ id, name, dataTypeId, isRequired, isArray }) => {
    const { enumId, enumValues, isNullable, constraints } = spec.fields[id]!;
    const { name: typeName = '', isPredefined = false } = spec.dataTypes[dataTypeId] ?? {};
    const plain = describeType({ id: dataTypeId, name: typeName, isPredefined });
    // A DATE of the format date is a text in the DTO.
    const own = plain === 'Date' && constraints?.format === 'date' ? 'string' : plain;
    const base = enumId === undefined ? own : `enum:${enumId}:${JSON.stringify(enumValues ?? 'all')}`;
    return { name: nameProperty(name), type: isArray ? `${base}[]` : base, isOptional: !isRequired, isNullable: isNullable === true };
  });

/** The data type an event carries, if the model still has it. */
export const resolvePayload = (spec: Spec, eventId: string): ResolvedDataType | undefined => resolveDataType(spec, spec.events?.[eventId]?.payloadDataTypeId);

/** What the parameters of an endpoint ask for, in their order. */
export const listEndpointTargets = (endpoint: ResolvedEndpoint): (Target & { local: string })[] =>
  listParameters(endpoint).map(({ name, source, type }) => ({ name: source, local: name, type: type === undefined ? 'string' : describeType(type), isOptional: false, isNullable: false }));

const formatAccess = (owner: string, field: string): string => (TYPESCRIPT.propertyName(field) === field ? `${owner}.${field}` : `${owner}[${TYPESCRIPT.stringLiteral(field)}]`);

/** The values the method of an endpoint holds: its parameters, and the parts of the path where a data type holds them. */
export function listEndpointValues(spec: Spec, endpoint: ResolvedEndpoint): Value[] {
  const { path } = endpoint.inputs;
  const values = listEndpointTargets(endpoint).map(({ local, ...target }) => ({ ...target, expression: local }));
  return [...(path ? describeFields(spec, path).map((field) => ({ ...field, expression: formatAccess('params', field.name) })) : []), ...values];
}

/**
 * The value for a target: the one of the same name and type, else the only one of exactly that type. Without one the target
 * is left out, so the compiler names it.
 */
export function pickValue(values: Value[], target: Target): string | undefined {
  const alike = values.filter((value) => value.type === target.type);
  const named = alike.find((value) => value.name === target.name && (target.isOptional || !value.isOptional) && (target.isNullable || !value.isNullable));
  const exact = alike.filter((value) => value.isOptional === target.isOptional && value.isNullable === target.isNullable);
  return (named ?? (exact.length === 1 ? exact[0] : undefined))?.expression;
}
