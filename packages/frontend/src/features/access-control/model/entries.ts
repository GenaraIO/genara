import type {
  AccessActorType,
  AccessEntry,
  AccessMatrixActor,
  AccessMatrixEndpoint,
  AccessMatrixResponse,
} from "@core/schemas/access-control";
import { translate } from "@/i18n";

type ActorRef = { type: AccessActorType; ref: string };

export const WORLD_REF = "World";

export const actorKey = (actor: ActorRef) => `${actor.type}:${actor.ref}`;

export const cellKey = (endpointId: string, actor: ActorRef) => `${endpointId}:${actorKey(actor)}`;

export const isWorld = (actor: ActorRef) => actor.type === "NAMED_ACTOR" && actor.ref === WORLD_REF;

export const isRole = (actor: ActorRef) => actor.type === "ROLE";

export const isAuthenticated = (actor: ActorRef) => actor.type === "AUTHENTICATED";

// "World" and "any valid token" are fixed refs, not names anyone typed, so they are shown in the reader's language.
export const callerLabel = (actor: ActorRef & { label: string }) => {
  if (isWorld(actor)) return translate("access", "world");
  return isAuthenticated(actor) ? translate("access", "authenticated") : actor.label;
};

// The deny-all marker: an AUTHENTICATED entry stored as not allowed. The endpoint is closed for every caller.
export const isClosedEntry = (entry: AccessEntry) => entry.actorType === "AUTHENTICATED" && !entry.allowed;

export const ownsEndpoint = (actor: ActorRef, endpoint: AccessMatrixEndpoint) =>
  actor.type === "SERVICE" && actor.ref === endpoint.serviceId;

export const isAllowed = (allowed: Map<string, boolean>, endpoint: AccessMatrixEndpoint, actor: ActorRef) =>
  allowed.get(cellKey(endpoint.id, actor)) === true;

export const countAllowed = (
  endpoints: AccessMatrixEndpoint[],
  actor: AccessMatrixActor,
  allowed: Map<string, boolean>,
) => endpoints.filter((endpoint) => isAllowed(allowed, endpoint, actor)).length;

export function indexEntries(entries: AccessEntry[]): Map<string, boolean> {
  const index = new Map<string, boolean>();
  for (const entry of entries) {
    index.set(cellKey(entry.endpointId, { type: entry.actorType, ref: entry.actorRef }), entry.allowed);
  }
  return index;
}

// Mirrors the server's upsert on the cached matrix, so a click shows before the round trip ends.
export function applyAccess(
  data: AccessMatrixResponse,
  endpointIds: string[],
  actorType: AccessActorType,
  actorRef: string,
  allowed: boolean,
): AccessMatrixResponse {
  const targets = new Set(endpointIds);
  // Disallowing any valid token removes the entry on the server, the deny-all marker included; it never stores false.
  if (actorType === "AUTHENTICATED" && !allowed) {
    return { ...data, entries: data.entries.filter((entry) => !(targets.has(entry.endpointId) && entry.actorType === actorType)) };
  }
  const entries = data.entries.map((entry) =>
    targets.has(entry.endpointId) && entry.actorType === actorType && entry.actorRef === actorRef
      ? { ...entry, allowed }
      : entry,
  );
  const present = new Set(
    entries
      .filter((e) => e.actorType === actorType && e.actorRef === actorRef)
      .map((e) => e.endpointId),
  );
  for (const endpointId of targets) {
    if (present.has(endpointId)) continue;
    entries.push({
      id: `pending:${endpointId}:${actorType}:${actorRef}`,
      endpointId,
      actorType,
      actorRef,
      allowed,
      description: "",
    });
  }
  return { ...data, entries };
}
