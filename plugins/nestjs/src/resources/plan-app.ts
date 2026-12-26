import { type AppUnit, HELPERS, type PluginContext, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { closesCycle, readCalls } from '../group/calls.js';
import { listResources, pickServiceFolder, type Resource } from './resources.js';

type Spec = PluginContext['specData'];

/** A resource at its place in the app. */
export type PlacedResource = Resource & {
  /** Its folder below src, such as `books`, or `orders/items` in a workload. */
  dir: string;
  /** What stands in front of its routes: the name of the service in a workload, so two services cannot collide. */
  prefix: string;
  /** The endpoints with a route; in a workload the others are methods for its services only. */
  routes: ResolvedEndpoint[];
  /** The service classes of other resources its endpoints call; `isCyclic` when they lead back here. */
  callees: { resource: PlacedResource; isCyclic: boolean }[];
};

export type AppPlan = { resources: PlacedResource[]; leaving: string[] };

const formatRoute = (spec: Spec, endpointId: string): string => {
  const endpoint = spec.endpoints[endpointId]!;
  return `${endpoint.method} ${endpoint.path} of ${spec.services[endpoint.serviceId]?.name}`;
};

/** Every resource of an app: those of its one service, or of all services of a workload, each in the folder of its service. */
export function planApp(spec: Spec, unit: AppUnit): AppPlan {
  if (!unit.grouped) {
    const resources = listResources(spec, unit.serviceIds[0]!).map((resource) => ({ ...resource, dir: resource.folder, prefix: '', routes: resource.endpoints, callees: [] }));
    return { resources, leaving: [] };
  }
  const { routed, direct, leaving } = readCalls(spec, new Set(unit.serviceIds));
  const services = unit.serviceIds.map((id) => ({ id, name: spec.services[id]!.name })).sort((left, right) => left.name.localeCompare(right.name));
  const resources: PlacedResource[] = services.flatMap(({ id, name }) =>
    listResources(spec, id).map((resource) => ({
      ...resource,
      dir: `${pickServiceFolder(name)}/${resource.folder}`,
      prefix: HELPERS.kebab(name),
      routes: resource.endpoints.filter((endpoint) => routed.has(endpoint.id)),
      callees: [],
    })),
  );

  const byEndpoint = new Map(resources.flatMap((resource) => resource.endpoints.map((endpoint) => [endpoint.id, resource] as const)));
  const calls = new Map<string, Set<string>>();
  for (const [from, to] of direct) {
    const [caller, callee] = [byEndpoint.get(from)!, byEndpoint.get(to)!];
    calls.set(caller.dir, (calls.get(caller.dir) ?? new Set()).add(callee.dir));
  }
  for (const resource of resources) {
    const targets = calls.get(resource.dir) ?? new Set();
    resource.callees = resources.filter((other) => targets.has(other.dir)).map((other) => ({ resource: other, isCyclic: closesCycle(calls, resource.dir, other.dir) }));
  }
  return { resources, leaving: leaving.map(([caller, endpointId]) => `${spec.services[caller]?.name} -> ${formatRoute(spec, endpointId)}`) };
}
