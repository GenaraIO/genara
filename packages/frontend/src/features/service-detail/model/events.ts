import type { ConnectionResponse } from "@core/schemas/connection";
import type { EventResponse } from "@/features/event";
import { translate } from "@/i18n";

export type EventRow = {
  event: EventResponse;
  payload: string;
  emittedBy: string[];
  subscribers: number;
};

type ServiceEventsInput = {
  serviceId: string;
  events: EventResponse[];
  connections: ConnectionResponse[];
  typeNames: Map<string, string>;
};

const CALLERS = new Set(["endpoint", "function"]);

function addTo(map: Map<string, Set<string>>, key: string, value: string) {
  const values = map.get(key) ?? new Set<string>();
  values.add(value);
  map.set(key, values);
}

// Events have no owner of their own: a service emits one when a connection goes from its endpoint or function to it.
// A subscriber is a service whose endpoint or function the event triggers.
export function serviceEvents(input: ServiceEventsInput): EventRow[] {
  const emitters = new Map<string, Set<string>>();
  const subscribers = new Map<string, Set<string>>();
  for (const { from, to } of input.connections) {
    if (to.type === "event" && CALLERS.has(from.type) && from.serviceId === input.serviceId) addTo(emitters, to.id, from.label);
    if (from.type === "event" && CALLERS.has(to.type) && to.serviceId) addTo(subscribers, from.id, to.serviceId);
  }

  return input.events
    .filter((event) => emitters.has(event.id))
    .map((event) => ({
      event,
      payload: input.typeNames.get(event.payloadDataTypeId) ?? "—",
      emittedBy: [...(emitters.get(event.id) ?? [])].filter(Boolean),
      subscribers: subscribers.get(event.id)?.size ?? 0,
    }))
    .sort((a, b) => a.event.name.localeCompare(b.event.name));
}

export const subscribersLabel = (count: number): string =>
  count === 0
    ? translate("serviceDetail", "events.noSubscribers")
    : translate("serviceDetail", "events.subscribers", { count });
