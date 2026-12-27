import { type AppUnit, HELPERS, type PluginContext, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { closesCycle, listTargets } from '../call-plan.js';
import { readCalls } from '../group/calls.js';
import { listKeys } from './calls.js';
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
  /** The service classes of other resources its methods call; `isCyclic` when they lead back here. */
  callees: { resource: PlacedResource; isCyclic: boolean }[];
};

/** `leaving`: the calls into or out of a workload, with the id of the calling service. */
export type AppPlan = { resources: PlacedResource[]; leaving: { caller: string; text: string }[] };

const formatRoute = (spec: Spec, endpointId: string): string => {
  const endpoint = spec.endpoints[endpointId]!;
  return `${endpoint.method} ${endpoint.path} of ${spec.services[endpoint.serviceId]?.name}`;
};

type Unlinked = Omit<PlacedResource, 'callees'>;

/** The resources with the ones each calls, which its service class takes in the constructor. */
function linkResources(resources: Unlinked[], targets: Map<string, string[]>): PlacedResource[] {
  const linked: PlacedResource[] = resources.map((resource) => ({ ...resource, callees: [] }));
  const byKey = new Map(linked.flatMap((resource) => listKeys(resource).map((key) => [key, resource.dir] as const)));
  const calls = new Map(linked.map((resource) => [resource.dir, new Set(listKeys(resource).flatMap((key) => targets.get(key) ?? []).flatMap((key) => byKey.get(key) ?? []).filter((dir) => dir !== resource.dir))]));
  for (const resource of linked) {
    resource.callees = linked.filter((other) => calls.get(resource.dir)!.has(other.dir)).map((other) => ({ resource: other, isCyclic: closesCycle(calls, resource.dir, other.dir) }));
  }
  return linked;
}

/** Every resource of an app: those of its one service, or of all services of a workload, each in the folder of its service. */
export function planApp(spec: Spec, unit: AppUnit, targets = listTargets(spec)): AppPlan {
  if (!unit.grouped) {
    const resources = listResources(spec, unit.serviceIds[0]!).map((resource) => ({ ...resource, dir: resource.folder, prefix: '', routes: resource.endpoints }));
    return { resources: linkResources(resources, targets), leaving: [] };
  }
  const { routed, leaving } = readCalls(spec, new Set(unit.serviceIds));
  const services = unit.serviceIds.map((id) => ({ id, name: spec.services[id]!.name })).sort((left, right) => left.name.localeCompare(right.name));
  const resources = services.flatMap(({ id, name }) =>
    listResources(spec, id).map((resource) => ({
      ...resource,
      dir: `${pickServiceFolder(name)}/${resource.folder}`,
      prefix: HELPERS.kebab(name),
      routes: resource.endpoints.filter((endpoint) => routed.has(endpoint.id)),
    })),
  );
  return { resources: linkResources(resources, targets), leaving: leaving.map(([caller, endpointId]) => ({ caller, text: `${spec.services[caller]?.name} -> ${formatRoute(spec, endpointId)}` })) };
}
