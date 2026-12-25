import type { ActivityFeedEntry } from "@/features/project";
import type { FrameworkOption } from "@/features/plugin";
import type { ActorResponse, ConnectionResponse } from "@core/schemas/connection";
import type { ResourceResponse } from "@core/schemas/resource";
import type { ServiceDependency } from "@core/schemas/flow";
import type { ServiceResponse } from "../types";

export type ServiceListDatabase = Pick<ResourceResponse, "id" | "name" | "kind">;

export type ServiceRow = {
  service: ServiceResponse;
  framework: FrameworkOption | undefined;
  endpointCount: number;
  typeCount: number;
  /** Endpoints the built-in World actor has a connection to. */
  publicCount: number;
  databases: ServiceListDatabase[];
  calls: string[];
  usedBy: string[];
  updatedAt: string;
  /** Who made the newest change, when the activity feed still holds it. */
  updatedBy: string | null;
};

export type AccessFilter = "all" | "public" | "internal";
export type ServiceSort = "updated" | "name" | "endpoints";

export const ACCESS_FILTERS: AccessFilter[] = ["all", "public", "internal"];
export const SERVICE_SORTS: ServiceSort[] = ["updated", "name", "endpoints"];
export const ALL = "all";
export const NO_DATABASE = "none";

export type ServiceListFilters = {
  query: string;
  /** Framework plugin ids; empty means every framework. */
  framework: string[];
  access: AccessFilter;
  database: string;
};

export const EMPTY_FILTERS: ServiceListFilters = { query: "", framework: [], access: "all", database: ALL };

export const isAccessFilter = (value: string): value is AccessFilter => ACCESS_FILTERS.includes(value as AccessFilter);
export const isServiceSort = (value: string): value is ServiceSort => SERVICE_SORTS.includes(value as ServiceSort);

const collectPublicEndpoints = (connections: ConnectionResponse[], actors: ActorResponse[]): Set<string> => {
  const world = new Set(actors.filter((actor) => actor.identity.kind === "public").map((actor) => actor.id));
  return new Set(
    connections
      .filter((connection) => connection.from.type === "actor" && world.has(connection.from.id) && connection.to.type === "endpoint")
      .map((connection) => connection.to.id),
  );
};

const isNewer = (a: string, b: string) => new Date(a).getTime() > new Date(b).getTime();

function findLastChange(
  feed: ActivityFeedEntry[],
  serviceId: string,
  endpointIds: Set<string>,
): ActivityFeedEntry | undefined {
  return feed
    .filter((entry) =>
      entry.entityType === "SERVICE" ? entry.entityId === serviceId : entry.entityType === "ENDPOINT" && endpointIds.has(entry.entityId),
    )
    .reduce<ActivityFeedEntry | undefined>((newest, entry) => (!newest || isNewer(entry.createdAt, newest.createdAt) ? entry : newest), undefined);
}

export function buildServiceRows(input: {
  services: ServiceResponse[];
  endpointIdsByService: Record<string, string[]>;
  typeCountByService: Record<string, number>;
  frameworkByService: Map<string, FrameworkOption | undefined>;
  connections: ConnectionResponse[];
  actors: ActorResponse[];
  databases: ResourceResponse[];
  dependencies: ServiceDependency[];
  feed: ActivityFeedEntry[];
}): ServiceRow[] {
  const publicIds = collectPublicEndpoints(input.connections, input.actors);
  const names = new Map(input.services.map((service) => [service.id, service.name]));
  const pickNames = (ids: string[]) =>
    [...new Set(ids)].flatMap((id) => {
      const name = names.get(id);
      return name ? [name] : [];
    });

  return input.services.map((service) => {
    const endpointIds = input.endpointIdsByService[service.id] ?? [];
    const change = findLastChange(input.feed, service.id, new Set(endpointIds));
    const changeIsNewest = change !== undefined && !isNewer(service.updatedAt, change.createdAt);
    return {
      service,
      framework: input.frameworkByService.get(service.id),
      endpointCount: endpointIds.length,
      typeCount: input.typeCountByService[service.id] ?? 0,
      publicCount: endpointIds.filter((id) => publicIds.has(id)).length,
      databases: input.databases
        .filter((database) => database.access.some((entry) => entry.serviceId === service.id))
        .map(({ id, name, kind }) => ({ id, name, kind })),
      calls: pickNames(input.dependencies.filter((edge) => edge.fromServiceId === service.id).map((edge) => edge.toServiceId)),
      usedBy: pickNames(input.dependencies.filter((edge) => edge.toServiceId === service.id).map((edge) => edge.fromServiceId)),
      updatedAt: changeIsNewest ? change.createdAt : service.updatedAt,
      updatedBy: changeIsNewest ? change.actorId : null,
    };
  });
}

export function filterServiceRows(rows: ServiceRow[], filters: ServiceListFilters): ServiceRow[] {
  const query = filters.query.trim().toLowerCase();
  return rows.filter((row) => {
    const { service } = row;
    const matchesQuery =
      !query ||
      service.name.toLowerCase().includes(query) ||
      (service.description ?? "").toLowerCase().includes(query) ||
      (service.baseUrl ?? "").toLowerCase().includes(query);
    const matchesFramework =
      filters.framework.length === 0 || (row.framework !== undefined && filters.framework.includes(row.framework.id));
    const matchesAccess = filters.access === "all" || (filters.access === "public") === row.publicCount > 0;
    const matchesDatabase =
      filters.database === ALL ||
      (filters.database === NO_DATABASE ? row.databases.length === 0 : row.databases.some((database) => database.id === filters.database));
    return matchesQuery && matchesFramework && matchesAccess && matchesDatabase;
  });
}

const byName = (a: ServiceRow, b: ServiceRow) => a.service.name.localeCompare(b.service.name);

export function sortServiceRows(rows: ServiceRow[], sort: ServiceSort): ServiceRow[] {
  const sorted = [...rows];
  if (sort === "name") return sorted.sort(byName);
  if (sort === "endpoints") return sorted.sort((a, b) => b.endpointCount - a.endpointCount || byName(a, b));
  return sorted.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime() || byName(a, b));
}

export const countActiveFilters = (filters: ServiceListFilters): number =>
  [filters.framework.length > 0, filters.access !== "all", filters.database !== ALL].filter(Boolean).length;
