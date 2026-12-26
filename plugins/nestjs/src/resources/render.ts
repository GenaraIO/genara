import { kebabCase, pascalCase } from '@genara-io/genarajs';
import type { PluginContext, ResolvedDataType, ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { buildDtoNames, buildRoutePath, httpCodeOf, listPathNames, methodMap, PARAMETERS } from '../template/controller.js';
import { declarationFor } from '../template/declaration.js';
import type { PluginInput } from '../template/plugin-input.js';
import { typeName } from '../readme.js';
import type { AccessPlan, RouteAccess } from '../access-control.js';
import type { PlacedResource } from './plan-app.js';

type Spec = PluginContext['specData'];
type Parameter = { name: string; type: string; decorator: string };

const NEST = '@nestjs/common';

/** The way from the folder of a resource up to src. */
const buildWayUp = (resource: PlacedResource): string => resource.dir.split('/').map(() => '..').join('/');

const buildDtoModule = (type: ResolvedDataType, up: string): string => `${up}/dto/${kebabCase(type.name)().toString()}.dto`;

/** The name of a type in this file, imported from its DTO file. A class is imported as a value: decorators need it at runtime. */
function useType(file: TypeScriptWriter, type: ResolvedDataType, plugins: PluginInput, onlyType: boolean, up: string): string {
  if (type.isPredefined) return typeName(type);
  const isClass = declarationFor(type.id, plugins).validation === 'class-validator';
  return file.use(buildDtoModule(type, up), pascalCase(type.name)().toString(), isClass && !onlyType ? {} : { form: 'type' });
}

/** The parameters of an endpoint, the same names for the handler and the method of the service. */
function buildParameters(file: TypeScriptWriter, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean, up: string): Parameter[] {
  const taken = new Set<string>(PARAMETERS.map(([, , name]) => name));
  const named = listPathNames(endpoint).map((name) => ({
    name: TYPESCRIPT.uniqueName(TYPESCRIPT.parameterName(name, 'param'), taken),
    type: 'string',
    decorator: onlyType ? '' : `@${file.use(NEST, 'Param')}(${TYPESCRIPT.stringLiteral(name)})`,
  }));
  const typed = PARAMETERS.flatMap(([slot, nest, name]) => {
    const type = endpoint.inputs[slot];
    if (type === undefined) return [];
    const annotation = useType(file, type, plugins, onlyType, up);
    if (onlyType) return [{ name, type: annotation, decorator: '' }];
    // The global ValidationPipe reads classes only: a schema goes to a pipe at the parameter.
    const [, schema] = type.isPredefined ? [] : buildDtoNames(type, plugins);
    const pipe = schema === undefined ? '' : `new ${file.use(`${up}/pipes/schema-validation.pipe`, 'SchemaValidationPipe')}(${file.use(buildDtoModule(type, up), schema)})`;
    return [{ name, type: annotation, decorator: `@${file.use(NEST, nest)}(${pipe})` }];
  });
  return [...named, ...typed];
}

function buildReturnType(file: TypeScriptWriter, spec: Spec, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean, up: string): string {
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

/** The constructor parameters for the services its endpoints call. */
function buildInjections(file: TypeScriptWriter, resource: PlacedResource, up: string): string[] {
  const taken = new Set(resource.handlers.values());
  return resource.callees.map(({ resource: callee, isCyclic }) => {
    const type = file.use(`${up}/${callee.dir}/${callee.folder}.service`, callee.service);
    const name = TYPESCRIPT.uniqueName(callee.field, taken);
    if (!isCyclic) return `private readonly ${name}: ${type}`;
    return `@${file.use(NEST, 'Inject')}(${file.use(NEST, 'forwardRef')}(() => ${type})) private readonly ${name}: Relation<${type}>`;
  });
}

/** A method per endpoint with its parameters and its answer; the body is empty, so there is nothing to take out before writing it. */
export function serviceTs(spec: Spec, resource: PlacedResource, plugins: PluginInput): string {
  const up = buildWayUp(resource);
  const isCyclic = resource.callees.some((callee) => callee.isCyclic);
  const file = startFile(resource.endpoints, [resource.service, ...(isCyclic ? ['Relation'] : [])], plugins, spec, true, up);
  const injections = buildInjections(file, resource, up);
  if (isCyclic) {
    file.line('// The classes import each other: a bare class as the type would be read before it is there.');
    file.line('type Relation<T> = T;');
    file.line();
  }
  file.line(`@${file.use(NEST, 'Injectable')}()`);
  file.line(`export class ${resource.service} {`);
  file.indent(() => {
    if (injections.length > 0) file.wrap('constructor(', injections, ') {}');
    resource.endpoints.forEach((endpoint, index) => {
      const parameters = buildParameters(file, endpoint, plugins, true, up);
      if (index > 0 || injections.length > 0) file.line();
      file.wrap(`async ${resource.handlers.get(endpoint)!}(`, parameters.map((parameter) => `${parameter.name}: ${parameter.type}`), `): Promise<${buildReturnType(file, spec, endpoint, plugins, true, up)}> {}`);
    });
  });
  file.line('}');
  return file.toString();
}

// One module: every service can take any other one, and what a plugin registers here reaches them all.
export const appModuleTs = (resources: PlacedResource[], isAccessChecked: boolean): string => {
  // Two services of a workload may both have a resource of one name: the second class gets an alias.
  const taken = new Set(['AppModule', 'Module', 'AccessControlModule']);
  const lines: string[] = isAccessChecked ? [`import { AccessControlModule } from './access-control/access-control.module';`] : [];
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
  return `import { Module } from '@nestjs/common';
${lines.map((line) => `${line}\n`).join('')}
@Module({
  imports: [${isAccessChecked ? 'AccessControlModule' : ''}],
  controllers: [${controllers.join(', ')}],
  providers: [${providers.join(', ')}],
})
export class AppModule {}
`;
};
