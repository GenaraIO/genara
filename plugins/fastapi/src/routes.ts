import { resolveServiceEndpoints, type SharedApp, type PathSegment, type ResolvedDataType, type ResolvedEndpoint, type ResolvedResponse } from '@genara-io/plugin-sdk';
import { formatPythonDocstring, formatPythonString, PYTHON, PYTHON_VOCABULARY } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import { writeAccessOption } from './access-control';
import { type Calls, listNeeds, writeCalls } from './calls.js';
import type { RouteAccess } from './route-access.js';
import type { Spec } from './spec';
import { listRouteValues } from './values.js';

// The forward direction of the spec-importer's FastAPI adapter: every slot is written in the one
// form the importer reads back into the same slot.

type Marker = 'Depends' | 'Query' | 'Header' | 'Form';

// Query, header and form are parameter models (FastAPI >= 0.115); the body is the model itself.
const SLOTS = [
  { slot: 'query', parameter: 'query', marker: 'Query' },
  { slot: 'headers', parameter: 'headers', marker: 'Header' },
  { slot: 'form', parameter: 'form', marker: 'Form' },
  { slot: 'body', parameter: 'body' },
] as const;

/** A handler parameter: a plain `str` without a class, the model itself without a marker; `argument` goes into the marker. */
export type Parameter = {
  name: string;
  className?: string;
  marker?: Marker;
  argument?: string;
  /** The part of the request a data type stands for. */
  slot?: 'path' | (typeof SLOTS)[number]['slot'];
  /** The name in the path of the model, where the parameter is a text of it. */
  source?: string;
};

/** FastAPI reads a header `trace_id` as `trace-id` unless told not to; the clients send the name the model has. */
const keepUnderscores = (dataType: ResolvedDataType): Pick<Parameter, 'argument'> =>
  dataType.fields.some((field) => field.name.includes('_')) ? { argument: 'convert_underscores=False' } : {};

export type RoutePlan = {
  endpoint: ResolvedEndpoint;
  functionName: string;
  method: string;
  route: string;
  parameters: Parameter[];
  /** The module the handler is in: one for all, or one per service of a workload. */
  module: string;
  /** Only the app itself calls it, so it is a function without a route. */
  isInner: boolean;
};

export const ROUTES_MODULE = 'app.routes';

// The APIRouter decorator per spec method; anything else has no FastAPI route.
const METHODS: Readonly<Record<string, string>> = {
  GET: 'get',
  POST: 'post',
  PUT: 'put',
  PATCH: 'patch',
  DELETE: 'delete',
  OPTIONS: 'options',
  HEAD: 'head',
};

function pickMethod(endpoint: ResolvedEndpoint): string {
  const method = Object.hasOwn(METHODS, endpoint.method) ? METHODS[endpoint.method] : undefined;
  if (method === undefined) throw new Error(`endpoint "${endpoint.name}" has the method "${endpoint.method}"; FastAPI routes ${Object.keys(METHODS).join(', ')}`);
  return method;
}

// A name Python and a route of Starlette both take as it is.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** What FastAPI looks for in the path to fill a field of a path model: its alias, or the attribute where Python cannot write the alias. */
const namePathField = (name: string): string =>
  IDENTIFIER.test(name) && PYTHON.renameProperty?.(name) === undefined ? name : (PYTHON.renameShadowingProperty?.(name) ?? PYTHON.memberName!(name));

/**
 * `customers/:id` -> `/customers/{id}` plus the names, made valid and distinct as Python parameters:
 * `:a-b` next to `:a_b`, or a repeated `:x`, gets the numbered form.
 */
export function buildRoutePath(path: PathSegment[], taken = new Set<string>(), fields: ReadonlySet<string> = new Set()): { route: string; names: string[] } {
  const names: string[] = [];
  const segments = path.map((segment) => {
    if ('text' in segment) return segment.text;
    const name = PYTHON.uniqueName(fields.has(segment.param) ? namePathField(segment.param) : PYTHON.parameterName(segment.param, 'param'), taken);
    names.push(name);
    return `{${name}}`;
  });
  return { route: `/${segments.join('/')}`, names };
}


/** The class a data type renders as, or undefined for a predefined one. */
const readClassName = (dataType: ResolvedDataType | undefined): string | undefined =>
  dataType === undefined || dataType.isPredefined ? undefined : PYTHON.typeName(dataType.name);

const listPathFields = (endpoint: ResolvedEndpoint): Set<string> =>
  new Set(readClassName(endpoint.inputs.path) === undefined ? [] : endpoint.inputs.path!.fields.map((field) => field.name));

/**
 * Path parameters. A path model becomes `path: Annotated[Model, Depends()]`: FastAPI fills each of
 * its fields named in the path from the path. Path names no field covers stay plain `str` params.
 */
function planPathParameters(endpoint: ResolvedEndpoint, names: string[], taken: Set<string>): Parameter[] {
  const model = readClassName(endpoint.inputs.path);
  const covered = new Set([...listPathFields(endpoint)].map(namePathField));
  const sources = endpoint.path.flatMap((segment) => ('text' in segment ? [] : [segment.param]));
  const parameters: Parameter[] = names.map((name, index) => ({ name, source: sources[index]! })).filter(({ name }) => !covered.has(name));
  if (model === undefined) return parameters;
  return [...parameters, { name: PYTHON.uniqueName('path', taken), className: model, marker: 'Depends', slot: 'path' }];
}

function planSlotParameters(endpoint: ResolvedEndpoint, taken: Set<string>): (Parameter & { slot: NonNullable<Parameter['slot']> })[] {
  const parameters: (Parameter & { slot: NonNullable<Parameter['slot']> })[] = [];
  for (const slot of SLOTS) {
    const className = readClassName(endpoint.inputs[slot.slot]);
    if (className === undefined) continue;
    const marker = 'marker' in slot ? slot.marker : undefined;
    parameters.push({ slot: slot.slot, name: PYTHON.uniqueName(slot.parameter, taken), className, ...(marker ? { marker } : {}), ...(marker === 'Header' ? keepUnderscores(endpoint.inputs[slot.slot]!) : {}) });
  }
  return parameters;
}

/** Every name a handler binds, worked out before the first import so no import can take one. */
function planRoute(endpoint: ResolvedEndpoint, functionName: string, module: string, isInner: boolean): RoutePlan {
  const { route, names } = buildRoutePath(endpoint.path, new Set(), listPathFields(endpoint));
  const taken = new Set(names);
  const parameters = [...planPathParameters(endpoint, names, taken), ...planSlotParameters(endpoint, taken)];
  return { endpoint, functionName, method: pickMethod(endpoint), route, parameters, module, isInner };
}

function writeParameter(parameter: Parameter, file: PythonWriter): string {
  if (parameter.className === undefined) return `${parameter.name}: str`;
  // The order of `use` picks who keeps a clashing name, so it stays as it was: the path model after `Annotated`.
  if (parameter.marker === 'Depends') file.use('typing', 'Annotated');
  const typeName = file.use('app.schemas', parameter.className);
  const marks = parameter.marker === undefined ? [] : [`${file.use('fastapi', parameter.marker)}(${parameter.argument ?? ''})`];
  // Not the headers: every client sends some of its own. A path has no field its route does not name.
  if (parameter.slot !== 'path' && parameter.slot !== 'headers') marks.push(`${file.use('app.known_fields', 'KnownFields')}()`);
  return `${parameter.name}: ${file.use('typing', 'Annotated')}[${[typeName, ...marks].join(', ')}]`;
}

// An import of the vocabulary, "from datetime import datetime": the module and the name.
const IMPORT_LINE = /^from (\S+) import (\S+)$/;

/** The Python expression of a predefined type (STRING is str), with its import; undefined for a name outside the vocabulary. */
function writePredefined(name: string, file: PythonWriter): string | undefined {
  const mapping = PYTHON_VOCABULARY.find((entry) => entry.id === name.toUpperCase())?.mappings.python;
  if (mapping === undefined) return undefined;
  const parsed = IMPORT_LINE.exec(mapping.imports?.[0] ?? '');
  return parsed === null ? mapping.type : file.use(parsed[1]!, parsed[2]!);
}

/** The Python name of a data type, with its import; undefined for a predefined one Python has none for. */
export const writeDataType = (dataType: ResolvedDataType, file: PythonWriter): string | undefined =>
  dataType.isPredefined ? writePredefined(dataType.name, file) : file.use('app.schemas', PYTHON.typeName(dataType.name));

export function writeResponse(response: ResolvedResponse | undefined, file: PythonWriter): string | undefined {
  const name = response && writeDataType(response.dataType, file);
  return name === undefined || !response?.isArray ? name : `list[${name}]`;
}

/** The names of the handlers of a service, given over all its endpoints. */
export function listHandlerNames(endpoints: ResolvedEndpoint[], used = new Set<string>(['router'])): Map<ResolvedEndpoint, string> {
  return new Map(endpoints.map((endpoint) => [endpoint, PYTHON.uniqueName(PYTHON.functionName(endpoint.name, 'route'), used)]));
}

/** What a client passes to an endpoint: the parameters of its method, a value per name in the path, and the other slots. */
export function planCall(endpoint: ResolvedEndpoint): { parameters: Parameter[]; pathValues: string[]; slots: { slot: string; name: string }[] } {
  const taken = new Set(['self']);
  const { names } = buildRoutePath(endpoint.path, taken);
  const path = planPathParameters(endpoint, names, taken);
  const model = path.find((parameter) => parameter.marker === 'Depends')?.name;
  const plain = new Set(path.filter((parameter) => parameter.name !== model).map((parameter) => parameter.name));
  const slots = planSlotParameters(endpoint, taken);
  return {
    parameters: [...path, ...slots],
    pathValues: names.map((name) => (plain.has(name) ? name : `${model}.${name}`)),
    slots: slots.map((parameter) => ({ slot: parameter.slot, name: parameter.name })),
  };
}

/** The success response is the return type; every other status with a model goes into `responses=`. */
function writeResponses(endpoint: ResolvedEndpoint, file: PythonWriter): { returns: string; options: string[] } {
  const returns = writeResponse(endpoint.success, file);
  const options: string[] = [];
  // A success response without a type returns None, but its status still belongs to the route.
  if (endpoint.success !== undefined && endpoint.success.status !== 200) options.push(`status_code=${endpoint.success.status}`);

  const others = endpoint.others.flatMap((response) => {
    const expression = writeResponse(response, file);
    return expression === undefined ? [] : [`${response.status}: {"model": ${expression}}`];
  });
  if (others.length > 0) options.push(`responses={${others.join(', ')}}`);
  return { returns: returns ?? 'None', options };
}

/** `calls` puts what the handler calls behind its own parameters, and a line per call into its body. */
function writeRoute(plan: RoutePlan, file: PythonWriter, access: RouteAccess | undefined, calls: Calls | undefined): void {
  const { endpoint, functionName, method, route } = plan;
  const key = `endpoint:${endpoint.id}`;
  const fields = calls?.routeFields.get(plan);
  const parameters = [
    ...plan.parameters.map((parameter) => writeParameter(parameter, file)),
    ...(calls ? listNeeds(calls, key).map((dependency) => `${fields!.get(dependency)}: ${dependency.write(file)}`) : []),
  ];
  const { returns, options } = writeResponses(endpoint, file);
  const allowed = access && writeAccessOption(access, file);
  if (allowed !== undefined) options.unshift(allowed);

  file.line().line();
  if (!plan.isInner) file.wrap(`@router.${method}(`, [formatPythonString(route), `operation_id=${formatPythonString(endpoint.name)}`, ...options], ')');
  file.wrap(`async def ${functionName}(`, parameters, `) -> ${returns}:`);
  file.indent(() => {
    // A docstring is a whole body in Python: a handler without calls is empty and nothing has to go before the code comes.
    file.line(formatPythonDocstring(endpoint.description || (plan.isInner ? `Runs ${endpoint.name}. Only this app calls it, so it has no route.` : `Serves ${endpoint.method} ${route}.`), ''));
    if (!calls) return;
    // A parameter can have the name of another handler, which it then hides.
    const bound = new Set([...plan.parameters.map(({ name }) => name), ...fields!.values()]);
    writeCalls(file, calls, key, listRouteValues(calls.typing, plan), { depth: 1, fields: fields!, bound, nameRoute: (callee) => (bound.has(callee.functionName) || callee.module !== plan.module ? undefined : callee.functionName) });
  });
}

/** The modules with the handlers of a service: one, or in the app of a workload one per service that has endpoints. */
export function listRouteModules(shared: SharedApp | undefined): { module: string; name: string; endpointIds: Set<string> }[] {
  const taken = new Set<string>();
  return (shared?.parts ?? [])
    .filter(({ endpointIds }) => endpointIds.length > 0)
    .map(({ name, endpointIds }) => ({ module: PYTHON.uniqueName(PYTHON.functionName(name, 'service'), taken), name, endpointIds: new Set(endpointIds) }));
}

/** The handlers of a service, one per endpoint. */
export function planRoutes(spec: Spec, serviceId: string, shared?: SharedApp): RoutePlan[] {
  const modules = listRouteModules(shared);
  const findModule = (id: string): string => {
    const part = modules.find(({ endpointIds }) => endpointIds.has(id));
    return part ? `${ROUTES_MODULE}.${part.module}` : ROUTES_MODULE;
  };
  return [...listHandlerNames(resolveServiceEndpoints(spec, serviceId))].map(([endpoint, name]) => planRoute(endpoint, name, findModule(endpoint.id), shared?.innerEndpointIds.includes(endpoint.id) ?? false));
}

/** `app/routes.py`: one handler per endpoint with a docstring and its calls; `access` says who may call each, in a service that checks it. */
export function renderRoutes(plans: RoutePlan[], access?: ReadonlyMap<string, RouteAccess>, calls?: Calls): string {
  // A handler or parameter named like an import would shadow it; the import gives way.
  const names = plans.flatMap((plan) => [
    ...plan.parameters.map((parameter) => parameter.name),
    ...(calls ? listNeeds(calls, `endpoint:${plan.endpoint.id}`).map((dependency) => calls.routeFields.get(plan)!.get(dependency)!) : []),
  ]);
  const file = createPythonWriter().declare('router', ...plans.map((plan) => plan.functionName), ...names);
  file.line(`router = ${file.use('fastapi', 'APIRouter')}()`);
  for (const plan of plans) writeRoute(plan, file, access?.get(plan.endpoint.id), calls);
  return file.toString();
}

/** The files with the handlers, by path below the folder of the service: `app/routes.py`, or `app/routes/` with a module per service of a workload. */
export function renderRouteFiles(plans: RoutePlan[], shared: SharedApp | undefined, access: ReadonlyMap<string, RouteAccess> | undefined, calls: Calls): [path: string, source: string][] {
  const modules = listRouteModules(shared);
  if (modules.length === 0) return [['app/routes.py', renderRoutes(plans, access, calls)]];
  const file = createPythonWriter().declare('router');
  file.line(`router = ${file.use('fastapi', 'APIRouter')}()`);
  const names = new Set(['router']);
  for (const { module } of modules) file.line(`router.include_router(${file.use(`${ROUTES_MODULE}.${module}`, 'router', { as: PYTHON.uniqueName(`${module}_router`, names) })})`);
  return [
    ['app/routes/__init__.py', file.toString()],
    ...modules.map(({ module }): [string, string] => [`app/routes/${module}.py`, renderRoutes(plans.filter((plan) => plan.module === `${ROUTES_MODULE}.${module}`), access, calls)]),
  ];
}
