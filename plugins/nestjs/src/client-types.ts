import { type AppUnit, eventSidesOf, HELPERS, type PluginContext, resolveDataType, type ResolvedDataType, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { TYPESCRIPT, TYPESCRIPT_BUILTINS } from '@genara-io/plugin-sdk/declaration';
import type { TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { describeFields, nameProperty } from './resources/values.js';
import type { ServiceClient } from './service-clients.js';
import { templateDeclarations } from './template/declaration.js';
import type { PluginInput } from './template/plugin-input.js';

type Spec = PluginContext['specData'];

/** The data types with these ids and all types inside them. */
function collectTypes(spec: Spec, roots: (string | undefined)[]): Set<string> {
  const inner = new Map<string, string[]>();
  for (const { parentDataTypeId, dataTypeId } of Object.values(spec.fields ?? {})) inner.set(parentDataTypeId, [...(inner.get(parentDataTypeId) ?? []), dataTypeId]);
  const found = new Set<string>();
  const open = [...roots];
  while (open.length > 0) {
    const id = open.pop();
    if (id === undefined || found.has(id)) continue;
    found.add(id);
    open.push(...(inner.get(id) ?? []));
  }
  return found;
}

/** The data types an app sends to other services and gets from them. */
export const listClientTypes = (clients: ServiceClient[]): ResolvedDataType[] =>
  clients.flatMap((client) => client.endpoints.flatMap(({ endpoint }) => [...Object.values(endpoint.inputs), endpoint.success?.dataType])).filter((type) => type !== undefined);

/**
 * The same input with an interface for every data type that only the calls to other services use: nobody checks such a
 * value here, so it needs no class. A type the app also has in a route, a function or an event stays what it is, and so
 * does one whose style the model names.
 */
export function planClientTypes(spec: Spec, unit: AppUnit, clients: ServiceClient[], plugins: PluginInput): PluginInput {
  if (clients.length === 0) return plugins;
  const isOwn = (serviceId: string): boolean => unit.serviceIds.includes(serviceId);
  const own = collectTypes(spec, [
    ...unit.serviceIds.flatMap((id) => resolveServiceEndpoints(spec, id)).flatMap(({ inputs, success, others }) => [...Object.values(inputs), success?.dataType, ...others.map(({ dataType }) => dataType)].map((type) => type?.id)),
    ...Object.values(spec.functions ?? {}).filter(({ serviceId }) => isOwn(serviceId)).flatMap(({ inputDataTypeId, outputDataTypeId }) => [inputDataTypeId, outputDataTypeId]),
    ...[...eventSidesOf(spec)].filter(([, { senders, receivers }]) => [...senders, ...receivers].some(isOwn)).map(([id]) => spec.events?.[id]?.payloadDataTypeId),
  ]);
  const plain = [...collectTypes(spec, listClientTypes(clients).map(({ id }) => id))].filter((id) => {
    const type = spec.dataTypes[id];
    return type !== undefined && !type.isPredefined && !own.has(id) && plugins.declarationByDataType?.[id] === undefined && type.declarationStyle !== templateDeclarations().defaultId;
  });
  return { ...plugins, declarationByDataType: { ...plugins.declarationByDataType, ...Object.fromEntries(plain.map((id) => [id, TYPESCRIPT_BUILTINS['interface']!])) } };
}

/** The constants of a client file that say where the types of its answers hold dates, which JSON has as text. */
export class DateFields {
  readonly #constants = new Map<string, { name: string; fields: string[] }>();
  readonly #taken = new Set(['SERVICE']);

  constructor(private readonly spec: Spec) {}

  /** The constant of a type, or undefined for one without a date in it or further down. */
  find(type: ResolvedDataType): string | undefined {
    const known = this.#constants.get(type.id);
    if (known) return known.name;
    if (![...collectTypes(this.spec, [type.id])].some((id) => this.listOwn(id).length > 0)) return undefined;
    const name = TYPESCRIPT.uniqueName(`${HELPERS.constant(type.name)}_DATES`, this.#taken);
    const constant = { name, fields: [] as string[] };
    // Known before its fields are read: a type may contain itself.
    this.#constants.set(type.id, constant);
    const own = new Set(this.listOwn(type.id));
    for (const field of type.fields) {
      const property = nameProperty(field.name);
      const inner = own.has(property) ? undefined : resolveDataType(this.spec, field.dataTypeId);
      const value = own.has(property) ? 'true' : inner && !inner.isPredefined ? this.find(inner) : undefined;
      if (value !== undefined) constant.fields.push(`${TYPESCRIPT.propertyName(property)}: ${value === 'true' ? value : `() => ${value}`}`);
    }
    return name;
  }

  /** Writes the constants found so far. */
  write(file: TypeScriptWriter): void {
    if (this.#constants.size === 0) return;
    const type = file.use('./call-service', 'DateFields', { form: 'type' });
    file.line('// JSON has dates as text: the fields that hold one, or a type with one.');
    for (const { name, fields } of this.#constants.values()) file.wrap(`const ${name}: ${type} = { `, fields, ' };');
  }

  /** The names of the fields that are a date or a list of dates. */
  private listOwn(id: string): string[] {
    const type = resolveDataType(this.spec, id);
    return type === undefined || type.isPredefined ? [] : describeFields(this.spec, type).filter((field) => field.type === 'Date' || field.type === 'Date[]').map((field) => field.name);
  }
}
