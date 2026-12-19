import type { AccessLevel, ResourceKind, ResourceResponse } from "@core/schemas/resource";
import type { WorkflowPalette, WorkflowResponse } from "@core/schemas/workflow";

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

export type AccessStep = { workflowId: string; workflowName: string; step: string | null };

export type ServiceUsage = {
  serviceId: string;
  serviceName: string;
  level: AccessLevel;
  steps: AccessStep[];
};

export type UsageCard = Omit<ServiceUsage, "level"> & { level?: AccessLevel };

const ELEMENT_TYPE: Record<ResourceKind, "database"> = { databases: "database" };

function ownerOf(palette: WorkflowPalette | undefined): Map<string, string> {
  const owners = new Map<string, string>();
  for (const entry of [...(palette?.endpoints ?? []), ...(palette?.processes ?? [])]) {
    if (entry.serviceId) owners.set(entry.id, entry.serviceId);
  }
  return owners;
}

// The endpoint or process of this service that has the arrow into the resource; null when none is drawn by name.
function stepsIn(workflow: WorkflowResponse, kind: ResourceKind, resourceId: string, serviceId: string, owners: Map<string, string>): string[] {
  const elements = new Map(workflow.elements.map((element) => [element.id, element]));
  return workflow.connectors.flatMap((connector) => {
    const target = elements.get(connector.destinationId);
    const origin = elements.get(connector.originId);
    if (target?.type !== ELEMENT_TYPE[kind] || target.refId !== resourceId) return [];
    if (!origin?.refId || owners.get(origin.refId) !== serviceId || !origin.label) return [];
    return [origin.label];
  });
}

/** Every service on the resource with the workflow steps that grant its access, writers first. */
export function serviceUsages(input: {
  kind: ResourceKind;
  resource: Pick<ResourceResponse, "id" | "access">;
  services: { id: string; name: string }[];
  workflows: WorkflowResponse[];
  palette: WorkflowPalette | undefined;
}): ServiceUsage[] {
  const owners = ownerOf(input.palette);
  return input.resource.access
    .map((entry) => ({
      serviceId: entry.serviceId,
      serviceName: input.services.find((service) => service.id === entry.serviceId)?.name ?? entry.serviceId,
      level: entry.level,
      steps: entry.workflows.flatMap((granted): AccessStep[] => {
        const workflow = input.workflows.find((each) => each.id === granted.id);
        const steps = workflow ? stepsIn(workflow, input.kind, input.resource.id, entry.serviceId, owners) : [];
        if (steps.length === 0) return [{ workflowId: granted.id, workflowName: granted.name, step: null }];
        return [...new Set(steps)].map((step) => ({ workflowId: granted.id, workflowName: granted.name, step }));
      }),
    }))
    .sort((a, b) => Number(a.level === "read") - Number(b.level === "read") || a.serviceName.localeCompare(b.serviceName));
}
