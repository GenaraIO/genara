import {
  effectiveAccess,
  resolveEngine,
  resolveKind,
  type AccessLevel,
  type DatabaseEngine,
  type DatabaseKind,
  type ProjectSpecification,
} from '@genara-io/model';

export const DATABASES_PLUGIN = 'genara/databases';
export const BUCKETS_PLUGIN = 'genara/buckets';

export type ResourceMember = { serviceId: string; name: string; level: AccessLevel };

/** A database of the spec, or an external tool the buckets plugin is installed on, with the services whose connections reach it, at their effective level; a database also names its kind and engine. */
export type PhysicalResource = { id: string; name: string; kind?: DatabaseKind; engine?: DatabaseEngine; services: ResourceMember[] };
export type PhysicalDatabase = PhysicalResource;

/** A workload's view of one resource: its name, its engine when it is a database, and what its connections let the service do with it. */
export type ResourceUse = { name: string; level: AccessLevel; engine?: DatabaseEngine };

function layoutOf(specData: ProjectSpecification): PhysicalResource[] {
  const records = specData.databases ?? {};
  const access = effectiveAccess(specData).resources;
  return Object.entries(records)
    .map(([id, resource]) => ({
      id,
      name: resource.name,
      kind: resolveKind(resource as { kind?: DatabaseKind; engine?: DatabaseEngine }),
      engine: resolveEngine(resource as { engine?: DatabaseEngine }),
      services: access
        .filter((entry) => entry.resourceId === id)
        .map((entry) => ({ serviceId: entry.serviceId, name: specData.services[entry.serviceId]?.name ?? entry.serviceId, level: entry.level }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Every database of the spec, each with the services its connections give access to. Sorted, so a render is stable.
 * With a plugin id, an installation scoped by `databaseIds` narrows the list to those databases; no scope means all.
 */
export function databaseLayout(specData: ProjectSpecification, pluginId?: string): PhysicalResource[] {
  const layout = layoutOf(specData);
  const scope = pluginId === undefined ? undefined : specData.plugins?.find((entry) => entry.id === pluginId)?.databaseIds;
  return scope?.length ? layout.filter((database) => scope.includes(database.id)) : layout;
}

/**
 * Every external tool the buckets plugin is installed on is a bucket, named like the tool. A connection from a service into the tool
 * reaches it; the connection carries no level, so every such service gets readwrite (a narrower right is the plugin's configuration).
 */
export function bucketLayout(specData: ProjectSpecification): PhysicalResource[] {
  const installed = specData.plugins?.find((entry) => entry.id === BUCKETS_PLUGIN && entry.enabled)?.toolIds ?? [];
  const { toolTargets } = effectiveAccess(specData);
  return installed
    .flatMap((toolId) => {
      const tool = specData.externalTools?.[toolId];
      if (!tool) return [];
      const serviceIds = [...new Set(toolTargets.filter((target) => target.toolId === toolId && target.actorType === 'SERVICE').map((target) => target.actorRef))];
      const services = serviceIds
        .map((serviceId) => ({ serviceId, name: specData.services[serviceId]?.name ?? serviceId, level: 'readwrite' as const }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return [{ id: toolId, name: tool.name, services }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The resources one service reaches, by name and level. */
export const usesOf = (layout: PhysicalResource[], serviceId: string): ResourceUse[] =>
  layout.flatMap((resource) => {
    const member = resource.services.find((entry) => entry.serviceId === serviceId);
    return member ? [{ name: resource.name, level: member.level, ...(resource.engine ? { engine: resource.engine } : {}) }] : [];
  });
