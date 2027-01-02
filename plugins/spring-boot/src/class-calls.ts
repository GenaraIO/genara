import { buildTypeName } from './java';
import type { ServiceFunction } from './functions.js';
import { buildHandlerNames, buildPathTemplate, findPathEnum, type Spec, type SpecEndpoint } from './render';
import type { Publisher } from './event-handlers.js';
import type { ServiceClient } from './service-clients';
import { buildFunctionArguments, buildHandlerArguments, describeField, describePathText, describeType, pickAll, type Target, type Value } from './values.js';

/** A class whose methods the connections lead to, in one of the packages of the service. */
export type Owner = { className: string; folder: string };

type Callee = { owner: Owner; method: string; buildArguments: (values: Value[]) => string[] };

/** The calls of a service: `targets` of the project's connections, and the methods those in its reach stand for. */
export type ServiceMethods = { targets: Map<string, string[]>; callees: Map<string, Callee>; owners: Owner[] };

/** What the connections add to a class: its fields and constructor, the classes it imports, and the lines of each method by key. */
export type ClassCalls = { head: string[]; imports: string[]; usesModels: boolean; lines: Map<string, string[]> };

export const NO_CALLS: ClassCalls = { head: [], imports: [], usesModels: false, lines: new Map() };

/** What a client asks for, in the order of its parameters; what is no record goes as pairs of text, which no method holds. */
function listClientTargets(spec: Spec, endpoint: SpecEndpoint, packageName: string): Target[] {
  const path = buildPathTemplate(endpoint.path).names.map((name) => {
    const field = findPathEnum(spec, endpoint, name);
    return field === undefined ? describePathText(name) : describeField(spec, field, packageName);
  });
  const records = ([[endpoint.queryParamDatatypeId, 'query'], [endpoint.headerDatatypeId, 'headers'], [endpoint.formDatatypeId, 'form']] as const).flatMap(([id, name]) => {
    if (!id) return [];
    const target = describeType(spec, id, name);
    return [target.key.startsWith('type:') ? target : { ...target, key: 'pairs' }];
  });
  return [...path, ...records, ...(endpoint.bodyDatatypeId ? [describeType(spec, endpoint.bodyDatatypeId, 'body')] : [])];
}

/** The two classes of a service, and which endpoints and functions their methods are. In the app of a workload each of its services has them. */
export type OwnClasses = { name: string; controller: Owner; service: Owner; has: (id: string) => boolean };

type Parts = { clients: ServiceClient[]; classes: OwnClasses[]; functions: ServiceFunction[]; publishers: Publisher[] };

/** Every method a connection of this service can lead to. */
export function planMethods(spec: Spec, serviceId: string, packageName: string, targets: Map<string, string[]>, { clients, classes, functions, publishers }: Parts): ServiceMethods {
  const callees = new Map<string, Callee>();
  const findClasses = (id: string): OwnClasses => classes.find(({ has }) => has(id))!;
  const clientOwners = clients.map(({ className, calls }): Owner => {
    const owner: Owner = { className, folder: 'clients' };
    const names = buildHandlerNames(calls.all.map(({ id }) => [id, spec.endpoints[id]!]));
    for (const { id } of calls.called) callees.set(`endpoint:${id}`, { owner, method: names.get(id)!, buildArguments: (values) => pickAll(values, listClientTargets(spec, spec.endpoints[id]!, packageName)) });
    return owner;
  });
  for (const [id, method] of buildHandlerNames(Object.entries(spec.endpoints).filter(([, endpoint]) => endpoint.serviceId === serviceId))) {
    callees.set(`endpoint:${id}`, { owner: findClasses(id).controller, method, buildArguments: (values) => buildHandlerArguments(spec, spec.endpoints[id]!, packageName, values) });
  }
  for (const { id, method, inputId } of functions) callees.set(`function:${id}`, { owner: findClasses(id).service, method, buildArguments: (values) => buildFunctionArguments(spec, inputId, packageName, values) });
  for (const { owner, methods } of publishers) {
    for (const [id, method] of methods) {
      const payload = findPayload(spec, id);
      callees.set(`event:${id}`, { owner, method, buildArguments: (values) => pickAll(values, payload === undefined ? [] : [describeType(spec, payload, 'payload')]) });
    }
  }
  return { targets, callees, owners: [...clientOwners, ...classes.map(({ service }) => service), ...classes.map(({ controller }) => controller), ...publishers.map(({ owner }) => owner)] };
}

/** The data type an event carries, if the model still has it. */
export function findPayload(spec: Spec, eventId: string): string | undefined {
  const id = spec.events?.[eventId]?.payloadDataTypeId;
  return id !== undefined && spec.dataTypes[id] !== undefined ? id : undefined;
}

export const findCallees = ({ targets, callees }: ServiceMethods, key: string): Callee[] => (targets.get(key) ?? []).flatMap((target) => callees.get(target) ?? []);

/** The name of a class in the code, imported unless a record has the same one: the import would hide that. */
export function useClass(spec: Spec, path: string, imports: string[]): string {
  const name = path.slice(path.lastIndexOf('.') + 1);
  if (Object.values(spec.dataTypes).some((type) => type.isPredefined !== true && buildTypeName(type.name) === name)) return path;
  imports.push(path);
  return name;
}

const buildFieldName = ({ className }: Owner): string => `${className.charAt(0).toLowerCase()}${className.slice(1)}`;

/** A method of a class: the values it holds, and the names of its parameters, which may hide a field. */
export type Caller = { key: string; values: Value[]; locals: string[]; callees?: Callee[] };

/** One line per connection, whatever its length: another connection then adds a line and changes no other. */
export function buildClassCalls(spec: Spec, packageName: string, self: Owner, methods: ServiceMethods, callers: Caller[]): ClassCalls {
  const used = new Set<Owner>();
  const lines = new Map(
    callers.map(({ key, values, locals, callees = findCallees(methods, key) }): [string, string[]] => [
      key,
      callees.map(({ owner, method, buildArguments }) => {
        const call = `${method}(${buildArguments(values).join(', ')});`;
        if (owner === self) return call;
        used.add(owner);
        const field = buildFieldName(owner);
        return `${locals.includes(field) ? 'this.' : ''}${field}.${call}`;
      }),
    ]),
  );
  const code = [...lines.values()].flat().join('\n');
  // A text made into the id of a record: `new SimpleTypeConverter().convertIfNecessary(id, UUID.class)`.
  const imports = /\bnew SimpleTypeConverter\(\)/.test(code) ? ['java.util.UUID', 'org.springframework.beans.SimpleTypeConverter'] : [];
  const fields = methods.owners.filter((owner) => used.has(owner)).map((owner) => {
    const type = self.folder === owner.folder ? owner.className : useClass(spec, `${packageName}.${owner.folder}.${owner.className}`, imports);
    // The other class may take this one as well, and Spring starts with no two beans that wait for each other.
    const isLazy = (self.folder === 'service' && owner.folder === 'web') || self.folder === owner.folder;
    return { type, name: buildFieldName(owner), mark: isLazy ? `@${useClass(spec, 'org.springframework.context.annotation.Lazy', imports)} ` : '' };
  });
  const head = fields.length === 0 ? [] : [
    ...fields.map(({ type, name }) => `  private final ${type} ${name};`),
    '',
    `  ${self.className}(${fields.map(({ type, name, mark }) => `${mark}${type} ${name}`).join(', ')}) {`,
    ...fields.map(({ name }) => `    this.${name} = ${name};`),
    '  }',
    '',
  ];
  // A record made of single values: `new Invoice(id)`.
  return { head, imports, usesModels: /\bnew [A-Z]/.test(code), lines };
}
