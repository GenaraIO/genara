import type {
  AccessMatrixActor,
  AccessMatrixEndpoint,
  AccessMatrixResponse,
} from "@core/schemas/access-control";
import { isAllowed, isRole, isWorld, ownsEndpoint } from "./entries";
import { groupState, matchesQuery, serviceGroups, type GroupState, type ServiceGroup } from "./groups";

export type CallerFilter = "all" | "allowed" | "blocked";

export interface CallerGroup extends ServiceGroup {
  granted: number;
  state: GroupState;
  visible: AccessMatrixEndpoint[];
}

const CALLER_RANK = { AUTHENTICATED: 1, SERVICE: 2, NAMED_ACTOR: 3, ROLE: 4 } as const;

const callerRank = (actor: AccessMatrixActor) => (isWorld(actor) ? 0 : CALLER_RANK[actor.type]);

// World first, then any valid token, the services, the workflow actors and the token roles; stable within each kind.
export const orderCallers = (actors: AccessMatrixActor[]) =>
  actors
    .map((actor, index) => ({ actor, index }))
    .sort((a, b) => callerRank(a.actor) - callerRank(b.actor) || a.index - b.index)
    .map(({ actor }) => actor);

// Roles typed in this session have no entry yet, so the matrix does not list them as actors.
export function mergeDraftRoles(actors: AccessMatrixActor[], roles: string[]): AccessMatrixActor[] {
  const known = new Set(actors.filter(isRole).map((actor) => actor.ref));
  const drafts = roles.filter((role) => !known.has(role)).map((role) => ({ type: "ROLE" as const, ref: role, label: role }));
  return [...actors, ...drafts];
}

export const reachableEndpoints = (data: AccessMatrixResponse, caller: AccessMatrixActor) =>
  data.endpoints.filter((endpoint) => !ownsEndpoint(caller, endpoint));

const passesFilter = (filter: CallerFilter, granted: boolean) =>
  filter === "all" || granted === (filter === "allowed");

export function callerGroups(
  data: AccessMatrixResponse,
  caller: AccessMatrixActor,
  allowed: Map<string, boolean>,
  { query, filter }: { query: string; filter: CallerFilter },
): CallerGroup[] {
  const needle = query.trim().toLowerCase();

  return serviceGroups(data)
    .filter((group) => !(caller.type === "SERVICE" && caller.ref === group.serviceId))
    .map((group) => {
      const visible = group.endpoints.filter(
        (endpoint) =>
          passesFilter(filter, isAllowed(allowed, endpoint, caller)) &&
          matchesQuery(endpoint, group.serviceName, needle),
      );
      const state = groupState(group.endpoints, caller, allowed);
      const granted = group.endpoints.filter((endpoint) => isAllowed(allowed, endpoint, caller)).length;
      return { ...group, granted, state, visible };
    })
    .filter((group) => group.visible.length > 0);
}
