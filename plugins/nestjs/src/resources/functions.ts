import { type PluginContext, resolveDataType, type ResolvedDataType, sha256 } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { sortByCreation } from '../event-methods.js';
import { declarationFor } from '../template/declaration.js';
import type { PluginInput } from '../template/plugin-input.js';
import { describeFields, describeType, pickValue, type Target, type Value } from './values.js';

type Spec = PluginContext['specData'];

/** A function of the model as a method: without an input it takes nothing, without an output it returns nothing. */
export type ServiceFunction = { id: string; name: string; description?: string; method: string; input?: ResolvedDataType; output?: ResolvedDataType };

// A name in letters the SDK cannot spell, such as Cyrillic ones, is told by the id of the function.
const nameMethod = (id: string, name: string): string => {
  const method = TYPESCRIPT.methodName(name, 'run');
  return method === 'run' ? TYPESCRIPT.methodName(`run ${sha256(id).slice(0, 6)}`) : method;
};

/** The functions of a service, each with a method name that `taken` does not have yet. */
export function listFunctions(spec: Spec, serviceId: string, taken: Set<string>): ServiceFunction[] {
  return sortByCreation(spec.functions)
    .filter(([, entry]) => entry.serviceId === serviceId)
    .map(([id, { name, description, inputDataTypeId, outputDataTypeId }]) => ({
      id,
      name,
      description,
      method: TYPESCRIPT.uniqueName(nameMethod(id, name), taken),
      input: resolveDataType(spec, inputDataTypeId),
      output: resolveDataType(spec, outputDataTypeId),
    }));
}

/** The name of the one parameter of a function whose input is not taken apart. */
export const PLAIN_INPUT = 'input';

// No binding of an async method in a class can have these names, and the SDK lets them pass as identifiers.
const UNBINDABLE = ['arguments', 'await', 'eval'];

const isBindable = (name: string): boolean => TYPESCRIPT.propertyName(name) === name && TYPESCRIPT.typeName(name) === name && !UNBINDABLE.includes(name);

/** The fields of an input as the method names them, or undefined for an input that is one value: a scalar, an enum, a type without fields. */
export function bindInput(spec: Spec, input: ResolvedDataType, plugins: PluginInput): (Target & { local: string })[] | undefined {
  if (input.isPredefined || input.fields.length === 0 || declarationFor(input.id, plugins).kind === 'enum') return undefined;
  const taken = new Set([...UNBINDABLE, ...input.fields.map((field) => field.name).filter(isBindable)]);
  return describeFields(spec, input).map((field) => ({ ...field, local: isBindable(field.name) ? field.name : TYPESCRIPT.uniqueName(TYPESCRIPT.parameterName(field.name, 'field'), taken) }));
}

/** `projectId`, or `'x-id': xId` for a field whose name cannot be a variable. */
export const formatBinding = ({ name, local }: { name: string; local: string }): string => (name === local ? name : `${TYPESCRIPT.propertyName(name)}: ${local}`);

const describeInput = (input: ResolvedDataType): Target => ({ name: PLAIN_INPUT, type: describeType(input), isOptional: false, isNullable: false });

/** The values a function holds while it runs. */
export function listFunctionValues(spec: Spec, { input }: ServiceFunction, plugins: PluginInput): Value[] {
  if (!input) return [];
  const fields = bindInput(spec, input, plugins);
  return fields?.map(({ local, ...field }) => ({ ...field, expression: local })) ?? [{ ...describeInput(input), expression: PLAIN_INPUT }];
}

/** What a call hands to a function: its input whole if the caller holds one, else an object of the fields the caller has a value for. */
export function buildFunctionArguments(spec: Spec, { input }: ServiceFunction, plugins: PluginInput, values: Value[]): string[] {
  if (!input) return [];
  const fields = bindInput(spec, input, plugins);
  const target = describeInput(input);
  const whole = fields ? values.find((value) => value.type === target.type && !value.isOptional && !value.isNullable)?.expression : pickValue(values, target);
  if (whole !== undefined || !fields) return whole === undefined ? [] : [whole];
  const given = fields.flatMap((field) => {
    const value = pickValue(values, field);
    return value === undefined ? [] : [formatBinding({ name: field.name, local: value })];
  });
  return [given.length === 0 ? '{}' : `{ ${given.join(', ')} }`];
}
