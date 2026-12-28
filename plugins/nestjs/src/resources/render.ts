import { kebabCase, pascalCase } from '@genara-io/genarajs';
import type { PluginContext, ResolvedDataType, ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { buildDtoNames, buildRoutePath, httpCodeOf, listParameters, methodMap, PARAMETERS } from '../template/controller.js';
import { declarationFor } from '../template/declaration.js';
import type { PluginInput } from '../template/plugin-input.js';
import { typeName } from '../readme.js';
import type { AccessPlan } from '../access-control.js';
import type { RouteAccess } from '../route-access.js';
import type { ServiceClient } from '../service-clients.js';
import { type AppCalls, buildKey, type EventClient, findCallees, formatCall, listKeys } from './calls.js';
import { bindInput, formatBinding, listFunctionValues, PLAIN_INPUT, type ServiceFunction } from './functions.js';
import type { PlacedResource } from './plan-app.js';
import { listEndpointValues, type Value } from './values.js';

type Spec = PluginContext['specData'];
type Parameter = { name: string; type: string; decorator: string };

const NEST = '@nestjs/common';
const DECORATORS = Object.fromEntries(PARAMETERS.map(([slot, nest]) => [slot, nest])) as Record<(typeof PARAMETERS)[number][0], string>;

/** The way from the folder of a resource up to src. */
const buildWayUp = (resource: PlacedResource): string => resource.dir.split('/').map(() => '..').join('/');

export const buildDtoModule = (type: ResolvedDataType, up: string): string => `${up}/dto/${kebabCase(type.name)().toString()}.dto`;

/** The name of a type in this file, imported from its DTO file. A class is imported as a value: decorators need it at runtime. */
export function useType(file: TypeScriptWriter, type: ResolvedDataType, plugins: PluginInput, onlyType: boolean, up: string): string {
  if (type.isPredefined) return typeName(type);
  const isClass = declarationFor(type.id, plugins).validation === 'class-validator';
  return file.use(buildDtoModule(type, up), pascalCase(type.name)().toString(), isClass && !onlyType ? {} : { form: 'type' });
}

/** The parameters of an endpoint, the same names for the handler and the method of the service. */
export function buildParameters(file: TypeScriptWriter, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean, up: string): Parameter[] {
  return listParameters(endpoint).map(({ name, source, slot, type }) => {
    if (slot === undefined || type === undefined) return { name, type: 'string', decorator: onlyType ? '' : `@${file.use(NEST, 'Param')}(${TYPESCRIPT.stringLiteral(source)})` };
    const annotation = useType(file, type, plugins, onlyType, up);
    if (onlyType) return { name, type: annotation, decorator: '' };
    // The global ValidationPipe reads classes only: a schema goes to a pipe at the parameter.
    const [, schema] = type.isPredefined ? [] : buildDtoNames(type, plugins);
    const pipe = schema === undefined ? '' : `new ${file.use(`${up}/pipes/schema-validation.pipe`, 'SchemaValidationPipe')}(${file.use(buildDtoModule(type, up), schema)})`;
    return { name, type: annotation, decorator: `@${file.use(NEST, DECORATORS[slot])}(${pipe})` };
  });
}

export function buildReturnType(file: TypeScriptWriter, spec: Spec, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean, up: string): string {
  if (httpCodeOf(spec, endpoint) === 204) return 'void';
  // Without a data type the model says nothing about the body.
  if (endpoint.success === undefined) return 'unknown';
  return `${useType(file, endpoint.success.dataType, plugins, onlyType, up)}${endpoint.success.isArray ? '[]' : ''}`;
}

/** The DTO names go first: a DTO called `Query` keeps its name and the decorator of Nest gives way. */
function startFile(endpoints: ResolvedEndpoint[], own: string[], plugins: PluginInput, spec: Spec, onlyType: boolean, up: string): TypeScriptWriter {
  const file = createTypeScriptWriter().declare(...own);
  for (const endpoint of endpoints) {
    for (const [slot] of PARAMETERS) if (endpoint.inputs[slot] !== undefined) useType(file, endpoint.inputs[slot], plugins, onlyType, up);
    buildReturnType(file, spec, endpoint, plugins, onlyType, up);
  }
  return file;
}

/** The decorator that says who may call; a closed route has none, the app refuses it for that. */
function buildAccessDecorator(file: TypeScriptWriter, access: RouteAccess, up: string): string | undefined {
  if (access.kind === 'closed') return undefined;
  if (access.kind === 'public') return `@${file.use('@nestjs/authentication', 'Public')}()`;
  if (access.kind === 'signedIn') return `@${file.use(`${up}/access-control/allow-callers`, 'AllowSignedIn')}()`;
  const lists = ([['roles', access.roles], ['services', access.services]] as const).filter(([, names]) => names.length > 0);
  const fields = lists.map(([key, names]) => `${key}: [${names.map((name) => TYPESCRIPT.stringLiteral(name)).join(', ')}]`);
  return `@${file.use(`${up}/access-control/allow-callers`, 'AllowCallers')}({ ${fields.join(', ')} })`;
}

/** Only for a resource with routes. */
export function controllerTs(spec: Spec, resource: PlacedResource, plugins: PluginInput, access?: AccessPlan): string {
  const up = buildWayUp(resource);
  const file = startFile(resource.routes, [resource.controller, resource.service], plugins, spec, false, up);
  file.line(`@${file.use(NEST, 'Controller')}(${resource.prefix === '' ? '' : TYPESCRIPT.stringLiteral(resource.prefix)})`);
  file.line(`export class ${resource.controller} {`);
  file.indent(() => {
    file.line(`constructor(private readonly ${resource.field}: ${resource.service}) {}`);
    for (const endpoint of resource.routes) {
      const parameters = buildParameters(file, endpoint, plugins, false, up);
      const handler = resource.handlers.get(endpoint)!;
      const status = httpCodeOf(spec, endpoint);
      file.line();
      file.line(`@${file.use(NEST, methodMap[endpoint.method as keyof typeof methodMap])}(${TYPESCRIPT.stringLiteral(buildRoutePath(endpoint.path))})`);
      const guard = access ? buildAccessDecorator(file, access.get(endpoint.id)!, up) : undefined;
      if (guard !== undefined) file.line(guard);
      if (status !== undefined) file.line(`@${file.use(NEST, 'HttpCode')}(${status})`);
      file.wrap(`${handler}(`, parameters.map((parameter) => `${parameter.decorator} ${parameter.name}: ${parameter.type}`), `): Promise<${buildReturnType(file, spec, endpoint, plugins, false, up)}> {`);
      file.indent(() => file.line(`return this.${resource.field}.${handler}(${parameters.map((parameter) => parameter.name).join(', ')});`));
      file.line('}');
    }
  });
  file.line('}');
  // The name of the service is reserved above, so its import is a line of its own.
  const [imports, body] = [file.formatImports(), file.toString().slice(file.formatImports().length)];
  return `${imports}\nimport { ${resource.service} } from './${resource.folder}.service';${body}`;
}

/** What the service classes of an app call, and the clients they can take. */
export type AppLinks = { calls: AppCalls; resources: PlacedResource[]; clients: ServiceClient[]; brokers: EventClient[] };

/** The constructor parameters for what its methods call, and the property that holds each. */
function buildInjections(file: TypeScriptWriter, resource: PlacedResource, up: string, { calls, resources, clients, brokers }: AppLinks): { parameters: string[]; fields: Map<object, string> } {
  const callees = new Map(resource.callees.map((callee) => [callee.resource.dir, callee]));
  const owners = new Set<object>(listKeys(resource).flatMap((key) => findCallees(calls, key).map(({ owner }) => owner)));
  const taken = new Set([...resource.handlers.values(), ...resource.functions.map(({ method }) => method)]);
  const fields = new Map<object, string>();
  // Named whether it is called or not: a new connection then renames no property the code already uses.
  const name = (owner: object, field: string): string => {
    fields.set(owner, TYPESCRIPT.uniqueName(field, taken));
    return fields.get(owner)!;
  };
  const inside = resources.filter(({ dir }) => dir !== resource.dir).flatMap((other) => {
    const field = name(other, other.field);
    const callee = callees.get(other.dir);
    if (callee === undefined) return [];
    const type = file.use(`${up}/${other.dir}/${other.folder}.service`, other.service);
    if (!callee.isCyclic) return [`private readonly ${field}: ${type}`];
    return [`@${file.use(NEST, 'Inject')}(${file.use(NEST, 'forwardRef')}(() => ${type})) private readonly ${field}: Relation<${type}>`];
  });
  const outside = clients.flatMap((client) => {
    const field = name(client, client.field);
    return owners.has(client) ? [`private readonly ${field}: ${file.use(`${up}/service-clients/${client.file}.client`, client.className)}`] : [];
  });
  const sent = brokers.filter((broker) => owners.has(broker)).map((broker) => `private readonly ${name(broker, broker.field)}: ${file.use(`${up}/${broker.module}`, broker.className)}`);
  return { parameters: [...inside, ...outside, ...sent], fields };
}

/** The head of a function: the fields of its input by name, so a call stays right when a field is added or moved. */
function buildFunctionHead(file: TypeScriptWriter, spec: Spec, entry: ServiceFunction, plugins: PluginInput, up: string): [string, string[], string] {
  const { method, input, output } = entry;
  const answer = `): Promise<${output ? useType(file, output, plugins, true, up) : 'void'}> {`;
  if (!input) return [`async ${method}(`, [], answer];
  const type = useType(file, input, plugins, true, up);
  const fields = bindInput(spec, input, plugins);
  return fields ? [`async ${method}({ `, fields.map(formatBinding), ` }: ${type}${answer}`] : [`async ${method}(`, [`${PLAIN_INPUT}: ${type}`], answer];
}

/**
 * A method per endpoint and per function with what it takes and answers. The body holds a line per connection to another
 * endpoint, function or event; without one it is empty, so there is nothing to take out before writing it.
 */
export function serviceTs(spec: Spec, resource: PlacedResource, plugins: PluginInput, links: AppLinks): string {
  const up = buildWayUp(resource);
  const isCyclic = resource.callees.some((callee) => callee.isCyclic);
  const file = startFile(resource.endpoints, [resource.service, ...(isCyclic ? ['Relation'] : [])], plugins, spec, true, up);
  for (const type of resource.functions.flatMap(({ input, output }) => [input, output])) if (type) useType(file, type, plugins, true, up);
  const { parameters: injections, fields } = buildInjections(file, resource, up, links);
  if (isCyclic) {
    file.line('// The classes import each other: a bare class as the type would be read before it is there.');
    file.line('type Relation<T> = T;');
    file.line();
  }
  const writeMethod = (key: string, [head, items, tail]: [string, string[], string], values: Value[]): void => {
    const callees = findCallees(links.calls, key);
    file.wrap(head, items, callees.length === 0 ? `${tail}}` : tail);
    if (callees.length === 0) return;
    file.indent(() => callees.forEach(({ owner, method, buildArguments }) => file.line(formatCall(fields.get(owner), method, buildArguments(values)))));
    file.line('}');
  };
  const methods = [
    ...resource.endpoints.map((endpoint) => () => {
      const parameters = buildParameters(file, endpoint, plugins, true, up);
      writeMethod(buildKey('endpoint', endpoint.id), [`async ${resource.handlers.get(endpoint)!}(`, parameters.map((parameter) => `${parameter.name}: ${parameter.type}`), `): Promise<${buildReturnType(file, spec, endpoint, plugins, true, up)}> {`], listEndpointValues(spec, endpoint));
    }),
    ...resource.functions.map((entry) => () => writeMethod(buildKey('function', entry.id), buildFunctionHead(file, spec, entry, plugins, up), listFunctionValues(spec, entry, plugins))),
  ];
  file.line(`@${file.use(NEST, 'Injectable')}()`);
  file.line(`export class ${resource.service} {`);
  file.indent(() => {
    if (injections.length > 0) file.wrap('constructor(', injections, ') {}');
    methods.forEach((write, index) => {
      if (index > 0 || injections.length > 0) file.line();
      write();
    });
  });
  file.line('}');
  return file.toString();
}

// One module: every service can take any other one, and what a plugin registers here reaches them all.
/** `own` are the modules this plugin wrote into the app, `handlers` what receives its events, by class and file. */
export const appModuleTs = (resources: PlacedResource[], own: [string, string][], handlers: [string, string][] = []): string => {
  // Two services of a workload may both have a resource of one name: the second class gets an alias.
  const taken = new Set(['AppModule', 'Module', ...own.map(([name]) => name)]);
  const lines: string[] = own.map(([name, module]) => `import { ${name} } from './${module}';`);
  const useClass = (name: string, module: string): string => {
    const alias = TYPESCRIPT.uniqueName(name, taken);
    lines.push(`import { ${name === alias ? name : `${name} as ${alias}`} } from './${module}';`);
    return alias;
  };
  const controllers: string[] = [];
  const providers: string[] = [];
  for (const resource of resources) {
    const base = `${resource.dir}/${resource.folder}`;
    if (resource.routes.length > 0) controllers.push(useClass(resource.controller, `${base}.controller`));
    providers.push(useClass(resource.service, `${base}.service`));
  }
  for (const [name, module] of handlers) providers.push(useClass(name, module));
  return `import { Module } from '@nestjs/common';
${lines.map((line) => `${line}\n`).join('')}
@Module({
  imports: [${own.map(([name]) => name).join(', ')}],
  controllers: [${controllers.join(', ')}],
  providers: [${providers.join(', ')}],
})
export class AppModule {}
`;
};
