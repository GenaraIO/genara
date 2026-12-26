import { readElements, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { listEmptyMethods } from './render.js';

// The route of a handler as genara/nestjs writes it: @Get('/books/:id'), or @Get2(...) where another import took the name.
const ROUTE = /@(Get|Post|Put|Patch|Delete|Options|Head)\d*\(('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\)/;

const buildKey = (verb: string, literal: string): string => `${verb.toUpperCase()} ${literal}`;

const buildRoute = (endpoint: ResolvedEndpoint): string =>
  buildKey(endpoint.method, TYPESCRIPT.stringLiteral(`/${endpoint.path.map((segment) => ('text' in segment ? segment.text : `:${segment.param}`)).join('/')}`));

/** The handler of each route of a controller; its service has a method of the same name. */
function readHandlers(controller: string): Map<string, string> {
  const handlers = new Map<string, string>();
  for (const member of readElements(controller).flatMap((element) => element.members)) {
    const route = ROUTE.exec(member.text);
    if (route) handlers.set(buildKey(route[1]!, route[2]!), member.name);
  }
  return handlers;
}

/**
 * The method that stands for each endpoint, by the file of its class. The controller next to it says so; an endpoint
 * without a route, which a workload has, is found by its own name if only one class has an empty method of that name.
 */
export function nameHandlers(endpoints: ResolvedEndpoint[], files: Map<string, string>, controllers: Map<string, string>): Map<string, Map<string, string>> {
  const result = new Map([...files.keys()].map((path) => [path, new Map<string, string>()]));
  const routes = new Map([...controllers].map(([path, source]) => [path, readHandlers(source)]));
  for (const endpoint of endpoints) {
    const routed = [...routes].find(([, handlers]) => handlers.has(buildRoute(endpoint)));
    if (routed) {
      result.get(routed[0])!.set(endpoint.id, routed[1].get(buildRoute(endpoint))!);
      continue;
    }
    const name = TYPESCRIPT.methodName(endpoint.name, 'handle');
    const owners = [...files].filter(([path, source]) => ![...routes.get(path)!.values()].includes(name) && listEmptyMethods(source).some((member) => member.name === name));
    if (owners.length === 1) result.get(owners[0]![0])!.set(endpoint.id, name);
  }
  return result;
}
