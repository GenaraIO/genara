import type { AccessMatrixActor, AccessMatrixEndpoint } from "@core/schemas/access-control";
import { callerLabel, isAllowed, ownsEndpoint } from "./entries";
import type { CallerFilter } from "./callers";

export interface ReceiverGroup {
  endpoint: AccessMatrixEndpoint;
  granted: number;
  total: number;
  visible: AccessMatrixActor[];
}

// A service never needs an entry to reach its own endpoints, so it is no caller of itself.
export const listCallersOf = (callers: AccessMatrixActor[], endpoint: AccessMatrixEndpoint) =>
  callers.filter((caller) => !ownsEndpoint(caller, endpoint));

export function buildReceiverGroups(
  endpoints: AccessMatrixEndpoint[],
  callers: AccessMatrixActor[],
  allowed: Map<string, boolean>,
  { query, filter }: { query: string; filter: CallerFilter },
): ReceiverGroup[] {
  const needle = query.trim().toLowerCase();

  return endpoints
    .map((endpoint) => {
      const possible = listCallersOf(callers, endpoint);
      const endpointHit = [endpoint.path, endpoint.name, endpoint.method].some((text) =>
        text.toLowerCase().includes(needle),
      );
      const visible = possible.filter(
        (caller) =>
          (filter === "all" || isAllowed(allowed, endpoint, caller) === (filter === "allowed")) &&
          (endpointHit || callerLabel(caller).toLowerCase().includes(needle)),
      );
      const granted = possible.filter((caller) => isAllowed(allowed, endpoint, caller)).length;
      return { endpoint, granted, total: possible.length, visible };
    })
    .filter((group) => group.visible.length > 0);
}
