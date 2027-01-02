import { HELPERS, type PluginContext, resolveDataType, type ResolvedDataType, type ServiceBroker } from '@genara-io/plugin-sdk';
import { formatPythonImports, PYTHON, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import type { PythonWriter } from '@genara-io/plugin-sdk/writer';
import { FUNCTIONS_CLASS, FUNCTIONS_MODULE, type ServiceFunction } from './functions.js';
import { nameSendMethods } from './event-names.js';
import { planCall, type RoutePlan } from './routes.js';
import { CLIENTS_PACKAGE, type ServiceClient } from './service-clients.js';
import { describeWhole, listRouteTargets, pickValue, type Target, type Typing, type Value } from './values.js';

type ModelSpec = PluginContext['specData'];

/** Something FastAPI hands to a method that calls it; `write` gives its annotation. */
export type Dependency = { name: string; client?: ServiceClient; broker?: { module: string; events: Set<string> }; write(file: PythonWriter): string };

type Callee =
  | { kind: 'function'; entry: ServiceFunction }
  | { kind: 'route'; plan: RoutePlan }
  /** A method of a client or of a broker; an argument without a parameter goes in by its place. */
  | { kind: 'method'; owner: Dependency; method: string; targets: (Target & { parameter?: string })[] };

/** What the methods of an app call: `targets` of the project's connections, and what those in reach of this app stand for. */
export type Calls = {
  typing: Typing;
  targets: Map<string, string[]>;
  callees: Map<string, Callee>;
  functions: ServiceFunction[];
  functionsDependency: Dependency;
  /** All a method of the app can take, in an order another connection does not change. */
  dependencies: Dependency[];
  /** The parameter of each route for each dependency, whether it takes it or not: a new connection then renames none. */
  routeFields: Map<RoutePlan, Map<Dependency, string>>;
};

type Parts = { spec: ModelSpec; typing: Typing; targets: Map<string, string[]>; routes: RoutePlan[]; functions: ServiceFunction[]; clients: ServiceClient[]; brokers: Pick<ServiceBroker, 'name' | 'published' | 'consumed'>[] };

const nameModule = (broker: string): string => PYTHON.functionName(HELPERS.kebab(broker));

/** What the plugin of a broker named Kafka writes: app/kafka.py with `Kafka`, `Consumer` and `EventHandler`. */
function describeBroker({ name, published, consumed }: Pick<ServiceBroker, 'name' | 'published' | 'consumed'>): Dependency {
  const module = nameModule(name);
  return { name: module, broker: { module: `app.${module}`, events: new Set([...published, ...consumed]) }, write: (file) => file.use(`app.${module}`, HELPERS.pascal(HELPERS.kebab(name))) };
}

export function planCalls({ spec, typing, targets, routes, functions, clients, brokers }: Parts): Calls {
  const names = new Set<string>(['functions', 'kafka', 'nats', ...brokers.map(({ name }) => nameModule(name))]);
  const writeClass = (module: string, name: string) => (file: PythonWriter) => `${file.use('typing', 'Annotated')}[${file.use(module, name)}, ${file.use('fastapi', 'Depends')}()]`;
  const functionsDependency: Dependency = { name: 'functions', write: writeClass(FUNCTIONS_MODULE, FUNCTIONS_CLASS) };
  const owners = clients.map((client): Dependency => ({ name: PYTHON.uniqueName(client.module, names), client, write: writeClass(`${CLIENTS_PACKAGE}.${client.module}`, client.className) }));
  const senders = brokers.map((broker): [Dependency, Set<string>] => [describeBroker(broker), new Set(broker.published)]);

  const callees = new Map<string, Callee>();
  for (const owner of owners) {
    for (const { endpoint, name } of owner.client!.methods) {
      callees.set(`endpoint:${endpoint.id}`, { kind: 'method', owner, method: name, targets: listRouteTargets(typing, { endpoint, parameters: planCall(endpoint).parameters }) });
    }
  }
  for (const plan of routes) callees.set(`endpoint:${plan.endpoint.id}`, { kind: 'route', plan });
  for (const entry of functions) callees.set(`function:${entry.id}`, { kind: 'function', entry });
  for (const [id, method] of nameSendMethods(spec)) {
    const owner = senders.find(([, published]) => published.has(id))?.[0];
    if (owner === undefined) continue;
    const payload = resolvePayload(spec, id);
    callees.set(`event:${id}`, { kind: 'method', owner, method, targets: payload ? [describeWhole(typing, 'payload', payload)] : [] });
  }

  const dependencies = [functionsDependency, ...owners, ...senders.map(([owner]) => owner)];
  const handlers = routes.map(({ functionName }) => functionName);
  const nameFields = ({ parameters }: RoutePlan): Map<Dependency, string> => {
    const taken = new Set(['router', ...handlers, ...parameters.map(({ name }) => name)]);
    return new Map(dependencies.map((dependency) => [dependency, PYTHON.uniqueName(dependency.name, taken)]));
  };
  return { typing, targets, callees, functions, functionsDependency, dependencies, routeFields: new Map(routes.map((plan) => [plan, nameFields(plan)])) };
}

/** The methods the connections of a method lead to, in the order of its lines. */
export const findCallees = ({ targets, callees }: Calls, key: string): Callee[] => (targets.get(key) ?? []).flatMap((target) => callees.get(target) ?? []);

/** What a method takes to make its calls. A handler it calls itself needs its own dependencies from it: only FastAPI fills them in. */
export function listNeeds(calls: Calls, key: string): Dependency[] {
  const needed = new Set(
    findCallees(calls, key).flatMap((callee) => {
      if (callee.kind === 'route') return listNeeds(calls, `endpoint:${callee.plan.endpoint.id}`);
      return callee.kind === 'function' ? [calls.functionsDependency] : [callee.owner];
    }),
  );
  return calls.dependencies.filter((dependency) => needed.has(dependency));
}

/** Where a line stands: how deep, the code that reads each dependency, and the names it cannot use for a handler. */
export type CallScope = {
  depth: number;
  fields: ReadonlyMap<Dependency, string>;
  bound: ReadonlySet<string>;
  /** The name of a handler in this file; without one the method imports it, since the modules of the handlers import `app.functions` themselves. */
  nameRoute?: (plan: RoutePlan) => string | undefined;
  /** The input of a function as one value, for another function with the same input. */
  whole?: { type: string; expression: string };
};

type Argument = { head: string; items?: string[] };

/** What a call hands to a function: its input whole if the caller holds one, else one made of the fields the caller has a value for. */
function buildInput(file: PythonWriter, typing: Typing, input: ResolvedDataType, values: Value[], whole: CallScope['whole']): Argument[] {
  const fields = typing.listFields(input);
  const target = describeWhole(typing, 'input', input);
  const given = fields
    ? (values.find((value) => value.type === target.type && !value.isOptional && !value.isNullable)?.expression ?? (whole?.type === target.type ? whole.expression : undefined))
    : pickValue(values, target);
  if (given !== undefined) return [{ head: given }];
  if (!fields) return [];
  const items = fields.flatMap((field) => {
    const value = pickValue(values, field);
    return value === undefined ? [] : [`${field.attribute}=${value}`];
  });
  return [{ head: file.use('app.schemas', PYTHON.typeName(input.name)), items }];
}

const listNamed = (targets: (Target & { parameter?: string })[], values: Value[]): Argument[] =>
  targets.flatMap((target) => {
    const value = pickValue(values, target);
    return value === undefined ? [] : [{ head: target.parameter === undefined ? value : `${target.parameter}=${value}` }];
  });

// The width genara/ruff formats to.
const LINE_WIDTH = 120;

/** One call per connection, on a line of its own if it fits: another connection then adds a line and changes no other. */
function writeCall(file: PythonWriter, depth: number, method: string, args: Argument[]): void {
  const plain = args.map(({ head, items }) => (items ? `${head}(${items.join(', ')})` : head));
  const indent = ' '.repeat(4 * depth);
  if (`${indent}await ${method}(${plain.join(', ')})`.length <= LINE_WIDTH) return void file.line(`await ${method}(${plain.join(', ')})`);
  file.wrap(`await ${method}(`, args.map(({ head, items }) => (items ? wrapPythonCall(`${indent}    `, `${head}(`, items, ')').trimStart() : head)), ')');
}

/** The lines of a method, one per connection to another endpoint, function or event; none without one. */
export function writeCalls(file: PythonWriter, calls: Calls, key: string, values: Value[], { depth, fields, bound, nameRoute, whole }: CallScope): void {
  const callees = findCallees(calls, key);
  const taken = new Set(bound);
  const imported = new Map<RoutePlan, string>();
  for (const callee of callees) if (callee.kind === 'route' && nameRoute?.(callee.plan) === undefined) imported.set(callee.plan, PYTHON.uniqueName(callee.plan.functionName, taken));
  if (imported.size > 0) {
    file.line(formatPythonImports([...imported].map(([{ functionName, module }, name]) => `from ${module} import ${functionName}${name === functionName ? '' : ` as ${name}`}`)));
    file.line();
  }
  for (const callee of callees) {
    if (callee.kind === 'method') {
      writeCall(file, depth, `${fields.get(callee.owner)}.${callee.method}`, listNamed(callee.targets, values));
    } else if (callee.kind === 'function') {
      const { method, input } = callee.entry;
      writeCall(file, depth, `${fields.get(calls.functionsDependency)}.${method}`, input ? buildInput(file, calls.typing, input, values, whole) : []);
    } else {
      const { plan } = callee;
      const handed = listNeeds(calls, `endpoint:${plan.endpoint.id}`).map((dependency) => ({ head: `${calls.routeFields.get(plan)!.get(dependency)}=${fields.get(dependency)}` }));
      writeCall(file, depth, imported.get(plan) ?? nameRoute!(plan)!, [...listNamed(listRouteTargets(calls.typing, plan), values), ...handed]);
    }
  }
}

/** The data type an event carries, if the model still has it. */
export const resolvePayload = (spec: ModelSpec, eventId: string): ResolvedDataType | undefined => resolveDataType(spec, spec.events?.[eventId]?.payloadDataTypeId);
