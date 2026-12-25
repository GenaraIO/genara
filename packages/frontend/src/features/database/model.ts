import type { AccessLevel, ResourceKind, ResourceResponse } from "@core/schemas/resource";
import type { ConnectionResponse } from "@core/schemas/connection";

export const PREFIX_GROUPING_FROM = 9;

/** How many services write and how many only read. */
export function usageCounts(access: Pick<ResourceResponse["access"][number], "level">[]): { write: number; read: number } {
  const write = access.filter((entry) => entry.level === "readwrite").length;
  return { write, read: access.length - write };
}

export type TableGroup<T> = { prefix: string | null; tables: T[] };

const prefixOf = (name: string) => {
  const underscore = name.indexOf("_");
  return underscore > 0 ? name.slice(0, underscore) : null;
};

// A long rail is easier to scan by family: order_item, order_status_history … sit under "order_*".
export function groupByPrefix<T extends { name: string }>(tables: T[]): TableGroup<T>[] {
  if (tables.length < PREFIX_GROUPING_FROM) return [{ prefix: null, tables }];
  const counts = new Map<string, number>();
  for (const table of tables) {
    const prefix = prefixOf(table.name);
    if (prefix) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  const loose: T[] = [];
  const groups = new Map<string, T[]>();
  for (const table of tables) {
    const prefix = prefixOf(table.name);
    if (prefix && (counts.get(prefix) ?? 0) > 1) groups.set(prefix, [...(groups.get(prefix) ?? []), table]);
    else loose.push(table);
  }
  return [
    ...(loose.length > 0 ? [{ prefix: null, tables: loose }] : []),
    ...[...groups.entries()].map(([prefix, grouped]) => ({ prefix, tables: grouped })),
  ];
}

/** One caller that grants a service its access: the endpoint or function, and the flow that draws it (none when no flow does). */
export type AccessStep = { flowId: string | null; flowName: string | null; step: string | null };

export type ServiceUsage = {
  serviceId: string;
  serviceName: string;
  level: AccessLevel;
  steps: AccessStep[];
};

export type UsageCard = Omit<ServiceUsage, "level"> & { level?: AccessLevel };

/** Every service whose endpoints or functions are connected to the resource, with those callers, writers first. */
export function serviceUsages(input: {
  resource: Pick<ResourceResponse, "id">;
  services: { id: string; name: string }[];
  connections: ConnectionResponse[];
}): ServiceUsage[] {
  const byService = new Map<string, ServiceUsage>();
  for (const connection of input.connections) {
    if (connection.to.id !== input.resource.id || !connection.from.serviceId) continue;
    const serviceId = connection.from.serviceId;
    const usage = byService.get(serviceId) ?? {
      serviceId,
      serviceName: input.services.find((service) => service.id === serviceId)?.name ?? serviceId,
      level: "read" as AccessLevel,
      steps: [],
    };
    if ((connection.access ?? "readwrite") === "readwrite") usage.level = "readwrite";
    const step = connection.from.label || null;
    if (connection.flows.length === 0) usage.steps.push({ flowId: null, flowName: null, step });
    for (const flow of connection.flows) usage.steps.push({ flowId: flow.id, flowName: flow.name, step });
    byService.set(serviceId, usage);
  }
  return [...byService.values()].sort(
    (a, b) => Number(a.level === "read") - Number(b.level === "read") || a.serviceName.localeCompare(b.serviceName),
  );
}
