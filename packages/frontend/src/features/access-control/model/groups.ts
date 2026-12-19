import type {
  AccessMatrixActor,
  AccessMatrixEndpoint,
  AccessMatrixResponse,
} from "@core/schemas/access-control";
import { countAllowed } from "./entries";

export interface ServiceGroup {
  serviceId: string;
  serviceName: string;
  endpoints: AccessMatrixEndpoint[];
}

export type GroupState = "all" | "some" | "none";

export const serviceNames = (actors: AccessMatrixActor[]) =>
  new Map(actors.filter((a) => a.type === "SERVICE").map((a) => [a.ref, a.label]));

export const matchesQuery = (endpoint: AccessMatrixEndpoint, serviceName: string, needle: string) =>
  needle === "" ||
  [endpoint.path, endpoint.name, endpoint.method, serviceName].some((text) =>
    text.toLowerCase().includes(needle),
  );

export function serviceGroups(data: AccessMatrixResponse, query = ""): ServiceGroup[] {
  const names = serviceNames(data.actors);
  const needle = query.trim().toLowerCase();
  const groups = new Map<string, ServiceGroup>();

  for (const endpoint of data.endpoints) {
    const serviceName = names.get(endpoint.serviceId) ?? endpoint.serviceId;
    if (!matchesQuery(endpoint, serviceName, needle)) continue;
    const group = groups.get(endpoint.serviceId) ?? {
      serviceId: endpoint.serviceId,
      serviceName,
      endpoints: [],
    };
    group.endpoints.push(endpoint);
    groups.set(endpoint.serviceId, group);
  }

  const sorted = [...groups.values()].sort((a, b) => a.serviceName.localeCompare(b.serviceName));
  for (const group of sorted) {
    group.endpoints.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  }
  return sorted;
}

export function groupState(
  endpoints: AccessMatrixEndpoint[],
  actor: AccessMatrixActor,
  allowed: Map<string, boolean>,
): GroupState {
  const granted = countAllowed(endpoints, actor, allowed);
  if (granted === 0) return "none";
  return granted === endpoints.length ? "all" : "some";
}
