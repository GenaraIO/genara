import { HELPERS, resolveServiceEndpoints, type PathSegment, type PluginContext, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { buildHandlerNames } from '../template/controller.js';
import { listFunctions, type ServiceFunction } from './functions.js';

type Spec = PluginContext['specData'];

/** The endpoints below one path, such as everything under /venues, with the folder and the classes that hold them. */
export type Resource = {
  folder: string;
  controller: string;
  service: string;
  /** The property of the controller that holds the service. */
  field: string;
  endpoints: ResolvedEndpoint[];
  handlers: Map<ResolvedEndpoint, string>;
  /** The functions of the service, all in the resource named after it: a function has no path that places it. */
  functions: ServiceFunction[];
};

// Folders and classes this plugin and others write into an app: src/health, PrismaService, KafkaService.
const RESERVED = new Set(['access-control', 'config', 'decorators', 'dto', 'filters', 'health', 'kafka', 'nats', 'pipes', 'prisma', 'service-clients', 'utils']);

// A leading part that names no resource: `api`, or a version such as `v1`.
const PREFIX = /^(api|v\d+)$/i;

/** Read off the path of the endpoint alone, so another endpoint never moves it to a different folder. */
function pickFolder(path: PathSegment[], serviceName: string): string {
  const named = path.flatMap((segment) => ('text' in segment && !PREFIX.test(segment.text) ? [HELPERS.kebab(segment.text)] : [])).find((name) => name !== '');
  const folder = named ?? HELPERS.kebab(serviceName);
  return RESERVED.has(folder) ? `${folder}-resource` : folder;
}

/** The folder of a service in a workload, below src next to those of the plugins. */
export const pickServiceFolder = (serviceName: string): string => {
  const folder = HELPERS.kebab(serviceName);
  return RESERVED.has(folder) ? `${folder}-service` : folder;
};

// Nest takes the first route that matches: /tickets/search has to come before /tickets/:id.
const buildRouteOrder = (endpoint: ResolvedEndpoint): string => endpoint.path.map((segment) => ('text' in segment ? '0' : '1')).join('');

const compareTexts = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** The resources of a service by name; one without endpoints, or with functions, has one named after itself. */
export function listResources(spec: Spec, serviceId: string): Resource[] {
  const { name } = spec.services[serviceId]!;
  const byFolder = new Map<string, ResolvedEndpoint[]>();
  for (const endpoint of resolveServiceEndpoints(spec, serviceId)) {
    const folder = pickFolder(endpoint.path, name);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), endpoint]);
  }
  const fallback = pickFolder([], name);
  const hasFunctions = Object.values(spec.functions ?? {}).some((entry) => entry.serviceId === serviceId);
  if (byFolder.size === 0 || (hasFunctions && !byFolder.has(fallback))) byFolder.set(fallback, []);
  const resources = [...byFolder]
    // The folder of the service can hold /:slug, which matches the routes of every other one: it comes last.
    .sort(([left], [right]) => Number(left === fallback) - Number(right === fallback) || compareTexts(left, right))
    .map(([folder, unsorted]) => {
      const endpoints = [...unsorted].sort((left, right) => compareTexts(buildRouteOrder(left), buildRouteOrder(right)));
      const className = TYPESCRIPT.className(folder, 'Resource');
      const field = TYPESCRIPT.parameterName(folder, 'resource');
      return { folder, controller: `${className}Controller`, service: `${className}Service`, field, endpoints, handlers: buildHandlerNames(endpoints, [field]), functions: [] as ServiceFunction[] };
    });
  if (!hasFunctions) return resources;
  // No function has the name of an endpoint of the service: genara/prisma finds the method of an endpoint without a route by it.
  const taken = new Set(resources.flatMap(({ field, endpoints, handlers }) => [field, ...handlers.values(), ...endpoints.map((endpoint) => TYPESCRIPT.methodName(endpoint.name, 'handle'))]));
  return resources.map((resource) => (resource.folder === fallback ? { ...resource, functions: listFunctions(spec, serviceId, taken) } : resource));
}
