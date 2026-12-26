import { type AppUnit, HELPERS, inUnit, type PluginContext, readElements } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';

type Endpoint = PluginContext['specData']['endpoints'][string];

/** A service class of genara/nestjs: its module below src and its name there. */
export type ServiceClass = { module: string; className: string };

/** The method that stands for an endpoint, with an expression per argument in the order the method takes them. */
export type Method = ServiceClass & { endpoint: Endpoint; name: string; args: string[] };

// A service in the folder of its name, such as customers/customers.service.ts below the folder it is searched in.
const IN_FOLDER = /^([^/]+)\/\1\.service\.ts$/;
// The class a file declares.
const CLASS = /export class (\w+)/;
// The route of a handler: @Get('/books/:id'), or @Get2(...) where another import took the name.
const ROUTE = /@(Get|Post|Put|Patch|Delete|Options|Head)\d*\(('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\)/;
// The parameter list of a method that answers a promise, and a name at the start of a parameter.
const PARAMETER_LIST = /\(([\s\S]*?)\): Promise</;
const PARAMETER_NAME = /^\s*(\w+)\??:/;
// A path parameter such as :projectId.
const PATH_PARAM = /:([A-Za-z_][A-Za-z0-9_]*)/g;

// What a Next route handler reads for a parameter genara/nestjs names after its place in the request.
const SOURCES: Record<string, string> = {
  headers: 'Object.fromEntries(request.headers)',
  params: 'await context.params',
  formdata: 'await readBody(request)',
  body: 'await readBody(request)',
  query: 'Object.fromEntries(new URL(request.url).searchParams)',
};

/** One expression per parameter; a name of its own is the next parameter of the path. */
function buildArguments(method: string, path: string): string[] {
  const inPath = [...path.matchAll(PATH_PARAM)].map((match) => match[1]!);
  const list = PARAMETER_LIST.exec(method)?.[1] ?? '';
  return list.split(',').flatMap((part) => {
    const name = PARAMETER_NAME.exec(part)?.[1];
    if (name === undefined) return [];
    return [SOURCES[name] ?? `(await context.params)[${JSON.stringify(inPath.shift() ?? name)}]`];
  });
}

const readMembers = (source: string) => readElements(source).flatMap((element) => element.members);

/** The service classes genara/nestjs wrote for one service, one per resource; in a workload below the folder of the service. */
async function readServices(ctx: PluginContext, unit: AppUnit, serviceName: string): Promise<{ module: string; source: string; controller: string }[]> {
  const folder = HELPERS.kebab(serviceName);
  // genara/nestjs adds -service to a folder whose name one of its own has, such as health.
  const roots = unit.grouped ? [`src/${folder}/`, `src/${folder}-service/`] : ['src/'];
  const all = await ctx.workspace.list(inUnit(unit, 'src'));
  for (const root of roots) {
    const files = all.filter((path) => path.startsWith(inUnit(unit, root)) && IN_FOLDER.test(path.slice(inUnit(unit, root).length))).sort();
    if (files.length === 0) continue;
    return Promise.all(
      files.map(async (path) => ({
        module: path.slice(inUnit(unit, 'src/').length, -'.ts'.length),
        source: (await ctx.workspace.read(path)) ?? '',
        controller: (await ctx.workspace.read(path.replace('.service.ts', '.controller.ts'))) ?? '',
      })),
    );
  }
  return [];
}

/**
 * The class and the method of each endpoint of a service. The controller names the method of a route; an endpoint without
 * one, which a workload has, is found by its own name if only one class has it.
 */
export async function locateMethods(ctx: PluginContext, unit: AppUnit, serviceId: string): Promise<Method[]> {
  const services = await readServices(ctx, unit, ctx.specData.services[serviceId]!.name);
  const endpoints = Object.values(ctx.specData.endpoints ?? {}).filter((endpoint) => endpoint.serviceId === serviceId);
  const located = endpoints.flatMap((endpoint): Method[] => {
    const route = `${endpoint.method} ${TYPESCRIPT.stringLiteral(endpoint.path)}`;
    const hits = services.flatMap((service) => {
      const handler = readMembers(service.controller).find((member) => {
        const match = ROUTE.exec(member.text);
        return match !== null && `${match[1]!.toUpperCase()} ${match[2]}` === route;
      });
      return handler ? [{ service, name: handler.name }] : [];
    });
    const byName = TYPESCRIPT.methodName(endpoint.name, 'handle');
    const candidates = hits.length > 0 ? hits : services.map((service) => ({ service, name: byName }));
    const found = candidates.flatMap(({ service, name }) => {
      const member = readMembers(service.source).find((each) => each.name === name);
      return member ? [{ endpoint, module: service.module, className: CLASS.exec(service.source)![1]!, name, args: buildArguments(member.text, endpoint.path) }] : [];
    });
    return found.length === 1 ? found : [];
  });
  return located.sort((left, right) => left.name.localeCompare(right.name) || left.module.localeCompare(right.module));
}
