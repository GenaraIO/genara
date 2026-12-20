import { resolveServiceEndpoints, type PathSegment, type ResolvedDataType, type ResolvedEndpoint, type ResolvedResponse } from '@genara-io/plugin-sdk';
import { formatPythonDocstring, formatPythonString, PYTHON, PYTHON_VOCABULARY } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import type { Spec } from './spec';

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

/** A handler parameter: a plain `str` without a class, the model itself without a marker. */
type Parameter = { name: string; className?: string; marker?: Marker };

type RoutePlan = { endpoint: ResolvedEndpoint; functionName: string; method: string; route: string; parameters: Parameter[] };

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

/**
 * `customers/:id` -> `/customers/{id}` plus the names, made valid and distinct as Python parameters:
 * `:a-b` next to `:a_b`, or a repeated `:x`, gets the numbered form.
 */
export function buildRoutePath(path: PathSegment[]): { route: string; names: string[] } {
  const taken = new Set<string>();
  const names: string[] = [];
  const segments = path.map((segment) => {
    if ('text' in segment) return segment.text;
    const name = PYTHON.uniqueName(PYTHON.parameterName(segment.param, 'param'), taken);
    names.push(name);
    return `{${name}}`;
  });
  return { route: `/${segments.join('/')}`, names };
}


/** The class a data type renders as, or undefined for a predefined one. */
const readClassName = (dataType: ResolvedDataType | undefined): string | undefined =>
  dataType === undefined || dataType.isPredefined ? undefined : PYTHON.typeName(dataType.name);

/**
 * Path parameters. A path model becomes `path: Annotated[Model, Depends()]`: FastAPI fills each of
 * its fields named in the path from the path. Path names no field covers stay plain `str` params.
 */
function planPathParameters(endpoint: ResolvedEndpoint, names: string[], taken: Set<string>): Parameter[] {
  const model = readClassName(endpoint.inputs.path);
  const covered = new Set(model === undefined ? [] : endpoint.inputs.path!.fields.map((field) => PYTHON.propertyName(field.name)));
  const parameters: Parameter[] = names.filter((name) => !covered.has(name)).map((name) => ({ name }));
  if (model === undefined) return parameters;
  return [...parameters, { name: PYTHON.uniqueName('path', taken), className: model, marker: 'Depends' }];
}

function planSlotParameters(endpoint: ResolvedEndpoint, taken: Set<string>): Parameter[] {
  const parameters: Parameter[] = [];
  for (const slot of SLOTS) {
    const className = readClassName(endpoint.inputs[slot.slot]);
    if (className === undefined) continue;
    const marker = 'marker' in slot ? slot.marker : undefined;
    parameters.push({ name: PYTHON.uniqueName(slot.parameter, taken), className, ...(marker ? { marker } : {}) });
  }
  return parameters;
}

/** Every name a handler binds, worked out before the first import so no import can take one. */
function planRoute(endpoint: ResolvedEndpoint, functionName: string): RoutePlan {
  const { route, names } = buildRoutePath(endpoint.path);
  const taken = new Set(names);
  const parameters = [...planPathParameters(endpoint, names, taken), ...planSlotParameters(endpoint, taken)];
  return { endpoint, functionName, method: pickMethod(endpoint), route, parameters };
}

function writeParameter(parameter: Parameter, file: PythonWriter): string {
  if (parameter.className === undefined) return `${parameter.name}: str`;
  // The order of `use` picks who keeps a clashing name, so it stays as it was: the path model after `Annotated`.
  if (parameter.marker === 'Depends') file.use('typing', 'Annotated');
  const typeName = file.use('app.schemas', parameter.className);
  if (parameter.marker === undefined) return `${parameter.name}: ${typeName}`;
  return `${parameter.name}: ${file.use('typing', 'Annotated')}[${typeName}, ${file.use('fastapi', parameter.marker)}()]`;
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

function writeResponse(response: ResolvedResponse | undefined, file: PythonWriter): string | undefined {
  if (response === undefined) return undefined;
  const className = readClassName(response.dataType);
  const name = response.dataType.isPredefined ? writePredefined(response.dataType.name, file) : className === undefined ? undefined : file.use('app.schemas', className);
  if (name === undefined) return undefined;
  return response.isArray ? `list[${name}]` : name;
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

function writeRoute(plan: RoutePlan, file: PythonWriter): void {
  const { endpoint, functionName, method, route } = plan;
  const parameters = plan.parameters.map((parameter) => writeParameter(parameter, file));
  const { returns, options } = writeResponses(endpoint, file);

  file.line().line();
  file.wrap(`@router.${method}(`, [formatPythonString(route), `operation_id=${formatPythonString(endpoint.name)}`, ...options], ')');
  file.wrap(`async def ${functionName}(`, parameters, `) -> ${returns}:`);
  file.indent(() => {
    if (endpoint.description) file.line(formatPythonDocstring(endpoint.description, ''));
    file.line(`raise ${file.use('fastapi', 'HTTPException')}(status_code=${file.use('fastapi', 'status')}.HTTP_501_NOT_IMPLEMENTED)`);
  });
}

/** `app/routes.py`: one handler per endpoint, each a stub that answers 501 until implemented. */
export function renderRoutes(spec: Spec, serviceId: string): string {
  const used = new Set<string>(['router']);
  const plans = resolveServiceEndpoints(spec, serviceId).map((endpoint) =>
    planRoute(endpoint, PYTHON.uniqueName(PYTHON.functionName(endpoint.name, 'route'), used)),
  );

  // A handler or parameter named `status` would shadow `from fastapi import status`; the import gives way.
  const file = createPythonWriter().declare(...used, ...plans.flatMap((plan) => plan.parameters.map((parameter) => parameter.name)));
  file.line(`router = ${file.use('fastapi', 'APIRouter')}()`);
  for (const plan of plans) writeRoute(plan, file);
  return file.toString();
}
