import { ProjectSpecificationAPI, type PluginElementType, type PluginReference, type ProjectSpecification } from '@genara-io/model';
import { HELPERS, listElements, type PluginContext, type SharedApp } from '@genara-io/plugin-sdk';
import { AppliedPluginsView, type ApplyStackInput, type LoadedPlugin } from './apply.js';

type Workload = NonNullable<ProjectSpecification['workloads']>[string];

/** A workload as one service: `lead` is the id it keeps, the one of its first member. */
type Merge = { name: string; description?: string | undefined; lead: string; members: string[] };

export type MergedSpec = {
  specData: ProjectSpecification;
  /** The service every merged one became, by its own id. */
  leads: Map<string, string>;
  sharedApps: Record<string, SharedApp>;
};

/**
 * The workloads whose framework runs once per service, so it knows services only. A framework that runs for the project,
 * such as genara/nestjs, puts the services of a workload together itself. One app has one framework: that of the first
 * member; a member of another one stays an app of its own.
 */
function listMerges(specData: ProjectSpecification, plugins: LoadedPlugin[]): Merge[] {
  const view = { specData, plugins: new AppliedPluginsView(plugins) };
  const frameworks = plugins
    .filter(({ manifest }) => manifest.contributes.runtime !== undefined)
    .map(({ manifest }) => ({ perService: manifest.target === 'service', services: new Set(listElements(view, manifest.id, 'service')) }));
  const taken = new Set<string>();
  const readAge = (id: string): number => new Date(specData.services[id]!.createdAt ?? 0).getTime();
  return Object.values(specData.workloads ?? {}).flatMap(({ name, description, serviceIds }: Workload) => {
    // The oldest first, whatever order the ids have: a service added later then changes no name of an earlier one.
    const present = serviceIds.filter((id) => specData.services[id] !== undefined && !taken.has(id)).sort((left, right) => readAge(left) - readAge(right));
    if (frameworks.some(({ perService, services }) => !perService && present.some((id) => services.has(id)))) return [];
    const framework = present.flatMap((id) => frameworks.find(({ services }) => services.has(id)) ?? [])[0];
    if (framework === undefined) return [];
    const members = present.filter((id) => framework.services.has(id));
    for (const id of members) taken.add(id);
    return [{ name, description, lead: members[0]!, members }];
  });
}

const mapValues = <Entry>(entries: Record<string, Entry> | undefined, change: (entry: Entry, id: string) => Entry): Record<string, Entry> =>
  Object.fromEntries(Object.entries(entries ?? {}).map(([id, entry]) => [id, change(entry, id)]));

/** The endpoints only the app itself calls: a line in the process stands for the call, so no route has to let it in. */
function listInnerEndpoints(specData: ProjectSpecification, members: string[]): string[] {
  const inside = new Set<string>();
  const outside = new Set<string>();
  for (const { from, to } of Object.values(specData.connections ?? {})) {
    if (to.type !== 'endpoint' || !members.includes(specData.endpoints[to.id]?.serviceId ?? '')) continue;
    if (from.type === 'actor' || from.type === 'externalTool') {
      if ((from.type === 'actor' ? specData.actors : specData.externalTools)?.[from.id] !== undefined) outside.add(to.id);
    } else if (from.type === 'event') {
      if (specData.events[from.id] !== undefined) inside.add(to.id);
    } else {
      const caller = (from.type === 'endpoint' ? specData.endpoints : specData.functions)[from.id]?.serviceId;
      if (caller !== undefined) (members.includes(caller) ? inside : outside).add(to.id);
    }
  }
  return [...inside].filter((id) => !outside.has(id)).sort();
}

/** New names for what two members call the same: the later one says its service too, so a member added last renames nothing. */
function renameRepeated(entries: Record<string, { name: string; serviceId: string }>, { members }: Merge, services: ProjectSpecification['services']): Map<string, string> {
  const renamed = new Map<string, string>();
  const earlier = new Set<string>();
  for (const member of members) {
    const own = Object.entries(entries).filter(([, { serviceId }]) => serviceId === member);
    for (const [id, { name }] of own) if (earlier.has(HELPERS.kebab(name))) renamed.set(id, HELPERS.camel(`${services[member]!.name} ${name}`));
    for (const [, { name }] of own) earlier.add(HELPERS.kebab(name));
  }
  return renamed;
}

/** One app has one environment, so two plain values for a variable cannot both hold. */
function assertOneEnvironment(specData: ProjectSpecification, { name, members }: Merge): void {
  const seen = new Map<string, { value: string; service: string }>();
  for (const { serviceId, variableId, overrideValue } of Object.values(specData.variableServiceAssociations ?? {})) {
    const variable = specData.variables[variableId];
    if (!members.includes(serviceId) || variable === undefined || variable.kind === 'secret' || variable.kind === 'file') continue;
    const [key, value, service] = [HELPERS.constant(variable.name), overrideValue ?? variable.value ?? '', specData.services[serviceId]!.name];
    const known = seen.get(key);
    if (known === undefined) seen.set(key, { value, service });
    else if (known.value !== value) throw new Error(`${name}: variable ${key} has different values for ${known.service} and ${service}, and an app has one environment`);
  }
}

/** The elements a plugin applies to, the members of an app as one. Own settings stay only where all of them have the same. */
function mergeElements(appliesTo: PluginReference['appliesTo'], leads: Map<string, string>): PluginReference['appliesTo'] {
  const service: PluginElementType = 'service';
  const merged = new Map<string, PluginReference['appliesTo'][number]>();
  for (const element of appliesTo) {
    const id = element.type === service ? (leads.get(element.id) ?? element.id) : element.id;
    const key = `${element.type}:${id}`;
    const known = merged.get(key);
    if (known === undefined) merged.set(key, { ...element, id });
    else if (JSON.stringify(known.configuration) !== JSON.stringify(element.configuration)) merged.set(key, { type: element.type, id });
  }
  return [...merged.values()];
}

/** Entries that say the same once their services are one. */
function dropRepeated<Entry extends object>(entries: Record<string, Entry>, buildKey: (entry: Entry) => unknown): Record<string, Entry> {
  const seen = new Set<string>();
  return Object.fromEntries(
    Object.entries(entries).filter(([, entry]) => {
      const key = JSON.stringify(buildKey(entry));
      return !seen.has(key) && seen.add(key);
    }),
  );
}

/**
 * The spec as plugins render it: each workload of a framework that runs per service is one service with the name of the
 * workload. It has the endpoints of its members below /<service>, their functions, variables and plugins. A call between
 * two members is then a call inside one service, which every plugin knows. Undefined when there is nothing to merge.
 */
export function mergeWorkloads(specData: ProjectSpecification, plugins: LoadedPlugin[]): MergedSpec | undefined {
  const merges = listMerges(specData, plugins);
  if (merges.length === 0) return undefined;

  const leads = new Map(merges.flatMap(({ lead, members }) => members.map((id) => [id, lead] as const)));
  const byLead = new Map(merges.map((merge) => [merge.lead, merge]));
  const moveService = <Entry extends { serviceId: string }>(entry: Entry): Entry => ({ ...entry, serviceId: leads.get(entry.serviceId) ?? entry.serviceId });
  const names = new Map<string, string>();
  const sharedApps: Record<string, SharedApp> = {};
  for (const merge of merges) {
    assertOneEnvironment(specData, merge);
    for (const entries of [specData.endpoints, specData.functions ?? {}]) for (const [id, name] of renameRepeated(entries, merge, specData.services)) names.set(id, name);
    const pick = (entries: Record<string, { serviceId: string }>, member: string): string[] => Object.keys(entries).filter((id) => entries[id]!.serviceId === member);
    sharedApps[merge.lead] = {
      parts: merge.members.map((id) => ({ id, name: specData.services[id]!.name, endpointIds: pick(specData.endpoints, id), functionIds: pick(specData.functions ?? {}, id) })),
      innerEndpointIds: listInnerEndpoints(specData, merge.members),
    };
  }

  const services = Object.fromEntries(
    Object.entries(specData.services).flatMap(([id, service]) => {
      const merge = byLead.get(id);
      if (merge === undefined) return leads.has(id) ? [] : [[id, service]];
      const members = merge.members.map((member) => specData.services[member]!.name).join(', ');
      return [[id, { ...service, name: merge.name, description: merge.description || `One app with ${members}.` }]];
    }),
  );
  const merged: ProjectSpecification = {
    ...specData,
    services,
    endpoints: mapValues(specData.endpoints, (endpoint, id) => {
      if (!leads.has(endpoint.serviceId)) return endpoint;
      const path = `/${[HELPERS.kebab(specData.services[endpoint.serviceId]!.name), ...endpoint.path.split('/').filter(Boolean)].join('/')}`;
      return { ...moveService(endpoint), name: names.get(id) ?? endpoint.name, path };
    }),
    functions: mapValues(specData.functions, (entry, id) => ({ ...moveService(entry), name: names.get(id) ?? entry.name })),
    variableServiceAssociations: dropRepeated(mapValues(specData.variableServiceAssociations, moveService), ({ serviceId, variableId }) => [serviceId, variableId]),
    ...(specData.relations ? { relations: dropRepeated(mapValues(specData.relations, moveService), ({ serviceId, from, to }) => [serviceId, from, to]) } : {}),
    ...(specData.plugins ? { plugins: specData.plugins.map((entry) => ({ ...entry, appliesTo: mergeElements(entry.appliesTo, leads) })) } : {}),
    // A member of another framework is an app of its own, as if no workload named it.
    workloads: Object.fromEntries(Object.entries(specData.workloads!).filter(([, { serviceIds }]) => !serviceIds.some((id) => leads.has(id)))),
  };
  return { specData: merged, leads, sharedApps };
}

/** The input of a run over the merged spec, and what the plugins may need besides it. */
export function mergeInput<Input extends ApplyStackInput>(input: Input): { input: Input; extras: Pick<PluginContext, 'sharedApps' | 'modelData'> } {
  const merged = mergeWorkloads(input.specData, input.plugins);
  if (merged === undefined) return { input, extras: {} };
  const ids = new Set(input.services.map(({ id }) => merged.leads.get(id) ?? id));
  return {
    input: { ...input, spec: new ProjectSpecificationAPI(merged.specData), specData: merged.specData, services: [...ids].map((id) => ({ id })) },
    extras: { sharedApps: merged.sharedApps, modelData: input.specData },
  };
}
