import { buildEnumNames, findEnum } from './enums';
import { buildFieldType, buildTypeReference, listFields, listHandlerParameters, nameComponents, type Spec, type SpecEndpoint, type SpecField } from './render';

/** Something a call has to give: two of one `key` mean the same in the model, and `java` is the class that holds it. */
export type Target = { name: string; key: string; java: string; isOptional: boolean; isNullable: boolean };

/** Something a method holds, with the code that reads it; `parts` are the values of its fields where it is taken apart. */
export type Value = Target & { expression: string; parts?: string[] };

/** A parameter of a handler: `local` is its name, `text` how it is declared, `plain` the same without what binds it to a request. */
export type Parameter = { slot: 'path' | 'query' | 'header' | 'form' | 'body'; local: string; text: string; plain: string; target: Target };

export const isRecord = (spec: Spec, dataTypeId: string): boolean => spec.dataTypes[dataTypeId] !== undefined && spec.dataTypes[dataTypeId].isPredefined !== true;

// An id is a text in a path and a UUID in a record: the same value in two classes.
const buildKey = (java: string): string => (java === 'UUID' ? 'String' : java);

export const describePathText = (name: string): Target => ({ name, key: 'String', java: 'String', isOptional: false, isNullable: false });

export function describeType(spec: Spec, dataTypeId: string, name: string): Target {
  const java = buildTypeReference(spec, dataTypeId);
  return { name, key: isRecord(spec, dataTypeId) ? `type:${dataTypeId}` : buildKey(java), java, isOptional: false, isNullable: false };
}

/** A field; one with an enum is only like another one of that enum with the same values. */
export function describeField(spec: Spec, field: SpecField, packageName: string): Target {
  const hasEnum = findEnum(spec, field) !== undefined;
  const java = hasEnum ? buildEnumNames(spec).get(field.enumId!)! : buildFieldType(spec, { ...field, isArray: false }, packageName).type;
  const plain = isRecord(spec, field.dataTypeId) ? `type:${field.dataTypeId}` : buildKey(java);
  const key = hasEnum ? `enum:${field.enumId}:${JSON.stringify(field.enumValues ?? 'all')}` : plain;
  // The items of a list are not converted one by one.
  const [listKey, listJava] = [`List<${hasEnum || plain.startsWith('type:') ? key : java}>`, `List<${java}>`];
  return { name: field.name, key: field.isArray ? listKey : key, java: field.isArray ? listJava : java, isOptional: !field.isRequired, isNullable: field.isNullable === true };
}

/** The values the method of an endpoint holds: its parameters, and its headers as the record of them. */
export function listEndpointValues(spec: Spec, endpoint: SpecEndpoint, packageName: string): Value[] {
  const { parameters } = listHandlerParameters(spec, endpoint, packageName);
  const values = parameters.filter(({ slot }) => slot !== 'header').map(({ local, target }) => ({ ...target, expression: local }));
  const parts = parameters.filter(({ slot }) => slot === 'header').map(({ local }) => local);
  if (parts.length === 0) return values;
  const headers = describeType(spec, endpoint.headerDatatypeId!, 'headers');
  return [...values, { ...headers, expression: `new ${headers.java}(${parts.join(', ')})`, parts }];
}

/** A value of a data type, and the fields of it that a record gives. */
export function listTypeValues(spec: Spec, dataTypeId: string, name: string, packageName: string): Value[] {
  const whole = { ...describeType(spec, dataTypeId, name), expression: name };
  if (!isRecord(spec, dataTypeId)) return [whole];
  return [whole, ...nameComponents(spec, dataTypeId).map(({ field, component }) => ({ ...describeField(spec, field, packageName), expression: `${name}.${component}()` }))];
}

function convert(value: Value, java: string): string {
  if (value.java === java) return value.expression;
  // Spring answers 400 to what its own converter cannot read; UUID.fromString would end in a 500.
  return java === 'UUID' ? `new SimpleTypeConverter().convertIfNecessary(${value.expression}, UUID.class)` : `${value.expression}.toString()`;
}

/**
 * The value for a target: the one of the same name and type, else the only one of exactly that type. Without one the target
 * is left out, so the compiler names it.
 */
export function pickValue(values: Value[], target: Target): string | undefined {
  const alike = values.filter((value) => value.key === target.key && (value.java === target.java || !(value.isOptional || value.isNullable)));
  const named = alike.find((value) => value.name === target.name && (target.isOptional || !value.isOptional) && (target.isNullable || !value.isNullable));
  const exact = alike.filter((value) => value.isOptional === target.isOptional && value.isNullable === target.isNullable);
  const value = named ?? (exact.length === 1 ? exact[0] : undefined);
  return value && convert(value, target.java);
}

const findWhole = (values: Value[], { key }: Target): Value | undefined => values.find((value) => value.key === key && !value.isOptional && !value.isNullable);

/** What a call hands to a target that may be missing: null says so. */
const pickOrNull = (values: Value[], target: Target): string[] => {
  const value = pickValue(values, target) ?? (target.isOptional ? 'null' : undefined);
  return value === undefined ? [] : [value];
};

/** What a call hands to a client, which takes the headers as their record. */
export const pickAll = (values: Value[], targets: Target[]): string[] => targets.flatMap((target) => pickValue(values, target) ?? []);

/** What a call hands to a handler of this service, which takes the headers one by one. */
export function buildHandlerArguments(spec: Spec, endpoint: SpecEndpoint, packageName: string, values: Value[]): string[] {
  const { parameters } = listHandlerParameters(spec, endpoint, packageName);
  const headers = endpoint.headerDatatypeId === undefined ? undefined : findWhole(values, describeType(spec, endpoint.headerDatatypeId, 'headers'));
  const components = headers === undefined ? [] : nameComponents(spec, endpoint.headerDatatypeId!).map(({ component }) => `${headers.expression}.${component}()`);
  const parts = headers?.parts ?? components;
  let count = 0;
  return parameters.flatMap(({ slot, target }) => {
    if (slot !== 'header') return pickValue(values, target) ?? [];
    return parts[count++] ?? (target.isOptional ? ['null'] : []);
  });
}

/** What a call hands to a function: its input whole if the caller holds one, else a new one of the fields the caller has a value for. */
export function buildFunctionArguments(spec: Spec, dataTypeId: string | undefined, packageName: string, values: Value[]): string[] {
  if (dataTypeId === undefined) return [];
  const target = describeType(spec, dataTypeId, 'input');
  if (!isRecord(spec, dataTypeId) || listFields(spec, dataTypeId).length === 0) return pickAll(values, [target]);
  const whole = findWhole(values, target);
  if (whole !== undefined) return [whole.expression];
  return [`new ${target.java}(${listFields(spec, dataTypeId).flatMap((field) => pickOrNull(values, describeField(spec, field, packageName))).join(', ')})`];
}
