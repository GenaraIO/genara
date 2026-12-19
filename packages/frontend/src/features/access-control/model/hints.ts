import type { AccessEntry, AccessMatrixEndpoint, AccessMatrixResponse } from "@core/schemas/access-control";
import { actorKey, isWorld } from "./entries";

/** Endpoints open to World that also allow other callers; the guards treat them as public, so the rest has no effect. */
export function findWorldShadowedEndpoints(data: AccessMatrixResponse): AccessMatrixEndpoint[] {
  const allowed = data.entries.filter((entry) => entry.allowed);
  const open = new Set(
    allowed.filter((entry) => isWorld({ type: entry.actorType, ref: entry.actorRef })).map((entry) => entry.endpointId),
  );
  const shadowed = new Set(
    allowed
      .filter((entry) => open.has(entry.endpointId) && !isWorld({ type: entry.actorType, ref: entry.actorRef }))
      .map((entry) => entry.endpointId),
  );
  return data.endpoints.filter((endpoint) => shadowed.has(endpoint.id));
}

/** Allowed entries naming a service or workflow actor the project no longer has; the guards keep such a route closed. */
export function findOrphanedEntries(data: AccessMatrixResponse): AccessEntry[] {
  const known = new Set(data.actors.map(actorKey));
  return data.entries.filter(
    (entry) =>
      entry.allowed &&
      (entry.actorType === "SERVICE" || entry.actorType === "NAMED_ACTOR") &&
      !known.has(actorKey({ type: entry.actorType, ref: entry.actorRef })),
  );
}
