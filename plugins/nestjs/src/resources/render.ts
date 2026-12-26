import { kebabCase, pascalCase } from '@genara-io/genarajs';
import type { PluginContext, ResolvedDataType, ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { buildDtoNames, buildRoutePath, httpCodeOf, listPathNames, methodMap, PARAMETERS } from '../template/controller.js';
import { declarationFor } from '../template/declaration.js';
import type { PluginInput } from '../template/plugin-input.js';
import { typeName } from '../readme.js';
import type { Resource } from './resources.js';

type Spec = PluginContext['specData'];
type Parameter = { name: string; type: string; decorator: string };

const NEST = '@nestjs/common';

const buildDtoModule = (type: ResolvedDataType): string => `../dto/${kebabCase(type.name)().toString()}.dto`;

/** The name of a type in this file, imported from its DTO file. A class is imported as a value: decorators need it at runtime. */
function useType(file: TypeScriptWriter, type: ResolvedDataType, plugins: PluginInput, onlyType: boolean): string {
  if (type.isPredefined) return typeName(type);
  const isClass = declarationFor(type.id, plugins).validation === 'class-validator';
  return file.use(buildDtoModule(type), pascalCase(type.name)().toString(), isClass && !onlyType ? {} : { form: 'type' });
}

/** The parameters of an endpoint, the same names for the handler and the method of the service. */
function buildParameters(file: TypeScriptWriter, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean): Parameter[] {
  const taken = new Set<string>(PARAMETERS.map(([, , name]) => name));
  const named = listPathNames(endpoint).map((name) => ({
    name: TYPESCRIPT.uniqueName(TYPESCRIPT.parameterName(name, 'param'), taken),
    type: 'string',
    decorator: onlyType ? '' : `@${file.use(NEST, 'Param')}(${TYPESCRIPT.stringLiteral(name)})`,
  }));
  const typed = PARAMETERS.flatMap(([slot, nest, name]) => {
    const type = endpoint.inputs[slot];
    if (type === undefined) return [];
    const annotation = useType(file, type, plugins, onlyType);
    if (onlyType) return [{ name, type: annotation, decorator: '' }];
    // The global ValidationPipe reads classes only: a schema goes to a pipe at the parameter.
    const [, schema] = type.isPredefined ? [] : buildDtoNames(type, plugins);
    const pipe = schema === undefined ? '' : `new ${file.use('../pipes/schema-validation.pipe', 'SchemaValidationPipe')}(${file.use(buildDtoModule(type), schema)})`;
    return [{ name, type: annotation, decorator: `@${file.use(NEST, nest)}(${pipe})` }];
  });
  return [...named, ...typed];
}

function buildReturnType(file: TypeScriptWriter, spec: Spec, endpoint: ResolvedEndpoint, plugins: PluginInput, onlyType: boolean): string {
  if (httpCodeOf(spec, endpoint) === 204) return 'void';
  // Without a data type the model says nothing about the body.
  if (endpoint.success === undefined) return 'unknown';
  return `${useType(file, endpoint.success.dataType, plugins, onlyType)}${endpoint.success.isArray ? '[]' : ''}`;
}

/** The DTO names go first: a DTO called `Query` keeps its name and the decorator of Nest gives way. */
function startFile(resource: Resource, own: string[], plugins: PluginInput, spec: Spec, onlyType: boolean): TypeScriptWriter {
  const file = createTypeScriptWriter().declare(...own);
  for (const endpoint of resource.endpoints) {
    for (const [slot] of PARAMETERS) if (endpoint.inputs[slot] !== undefined) useType(file, endpoint.inputs[slot], plugins, onlyType);
    buildReturnType(file, spec, endpoint, plugins, onlyType);
  }
  return file;
}

export function controllerTs(spec: Spec, resource: Resource, plugins: PluginInput): string {
  const file = startFile(resource, [resource.controller, resource.service], plugins, spec, false);
  file.line(`@${file.use(NEST, 'Controller')}()`);
  file.line(`export class ${resource.controller} {`);
  file.indent(() => {
    file.line(`constructor(private readonly ${resource.field}: ${resource.service}) {}`);
    for (const endpoint of resource.endpoints) {
      const parameters = buildParameters(file, endpoint, plugins, false);
      const handler = resource.handlers.get(endpoint)!;
      const status = httpCodeOf(spec, endpoint);
      file.line();
      file.line(`@${file.use(NEST, methodMap[endpoint.method as keyof typeof methodMap])}(${TYPESCRIPT.stringLiteral(buildRoutePath(endpoint.path))})`);
      if (status !== undefined) file.line(`@${file.use(NEST, 'HttpCode')}(${status})`);
      file.wrap(`${handler}(`, parameters.map((parameter) => `${parameter.decorator} ${parameter.name}: ${parameter.type}`), `): Promise<${buildReturnType(file, spec, endpoint, plugins, false)}> {`);
      file.indent(() => file.line(`return this.${resource.field}.${handler}(${parameters.map((parameter) => parameter.name).join(', ')});`));
      file.line('}');
    }
  });
  file.line('}');
  // The name of the service is reserved above, so its import is a line of its own.
  const [imports, body] = [file.formatImports(), file.toString().slice(file.formatImports().length)];
  return `${imports}\nimport { ${resource.service} } from './${resource.folder}.service';${body}`;
}

// A plain Error: a method added later must not need an import that went once every other method was written.
export function serviceTs(spec: Spec, resource: Resource, plugins: PluginInput): string {
  const file = startFile(resource, [resource.service], plugins, spec, true);
  file.line(`@${file.use(NEST, 'Injectable')}()`);
  file.line(`export class ${resource.service} {`);
  file.indent(() => {
    resource.endpoints.forEach((endpoint, index) => {
      const parameters = buildParameters(file, endpoint, plugins, true);
      if (index > 0) file.line();
      file.wrap(`async ${resource.handlers.get(endpoint)!}(`, parameters.map((parameter) => `${parameter.name}: ${parameter.type}`), `): Promise<${buildReturnType(file, spec, endpoint, plugins, true)}> {`);
      file.indent(() => file.line(`throw new Error(${TYPESCRIPT.stringLiteral(`${endpoint.method} ${buildRoutePath(endpoint.path)} is not implemented`)});`));
      file.line('}');
    });
  });
  file.line('}');
  return file.toString();
}

// One module: every service can take any other one, and what a plugin registers here reaches them all.
export const appModuleTs = (resources: Resource[]): string => {
  const routed = resources.filter((resource) => resource.endpoints.length > 0);
  return `import { Module } from '@nestjs/common';
${resources.map((resource) => `${resource.endpoints.length > 0 ? `import { ${resource.controller} } from './${resource.folder}/${resource.folder}.controller';\n` : ''}import { ${resource.service} } from './${resource.folder}/${resource.folder}.service';\n`).join('')}
@Module({
  imports: [],
  controllers: [${routed.map((resource) => resource.controller).join(', ')}],
  providers: [${resources.map((resource) => resource.service).join(', ')}],
})
export class AppModule {}
`;
};
