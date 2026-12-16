import type { EventResponse } from "@/features/event";
import type { WorkflowPalette, WorkflowResponse } from "@/features/workflow";
import { translate } from "@/i18n";

export type EventRow = {
  event: EventResponse;
  payload: string;
  emittedBy: string[];
  subscribers: number;
};

type WorkflowElement = WorkflowResponse["elements"][number];
type Connection = [origin: WorkflowElement, destination: WorkflowElement];

type EventLinks = {
  emitters: Map<string, Set<string>>;
  subscribers: Map<string, Set<string>>;
};

type ServiceEventsInput = {
  serviceId: string;
  events: EventResponse[];
  workflows: WorkflowResponse[];
  palette: WorkflowPalette | undefined;
  typeNames: Map<string, string>;
};

function addTo(map: Map<string, Set<string>>, key: string, value: string) {
  const values = map.get(key) ?? new Set<string>();
  values.add(value);
  map.set(key, values);
}

function ownerServiceById(palette: WorkflowPalette | undefined): Map<string, string> {
  const owners = new Map<string, string>();
  for (const entry of [...(palette?.endpoints ?? []), ...(palette?.processes ?? [])]) {
    if (entry.serviceId) owners.set(entry.id, entry.serviceId);
  }
  return owners;
}

function connectionsOf(workflow: WorkflowResponse): Connection[] {
  const elements = new Map(workflow.elements.map((element) => [element.id, element]));
  return workflow.connectors.flatMap((connector): Connection[] => {
    const origin = elements.get(connector.originId);
    const destination = elements.get(connector.destinationId);
    return origin && destination ? [[origin, destination]] : [];
  });
}

function recordEmitter(links: EventLinks, [origin, destination]: Connection, owners: Map<string, string>, serviceId: string) {
  if (destination.type !== "event" || !destination.refId) return;
  if (origin.type === "event" || !origin.refId) return;
  if (owners.get(origin.refId) !== serviceId) return;
  addTo(links.emitters, destination.refId, origin.label);
}

function recordSubscriber(links: EventLinks, [origin, destination]: Connection, owners: Map<string, string>) {
  if (origin.type !== "event" || !origin.refId || !destination.refId) return;
  const subscriber = owners.get(destination.refId);
  if (subscriber) addTo(links.subscribers, origin.refId, subscriber);
}

function collectEventLinks(workflows: WorkflowResponse[], owners: Map<string, string>, serviceId: string): EventLinks {
  const links: EventLinks = { emitters: new Map(), subscribers: new Map() };
  for (const workflow of workflows) {
    for (const connection of connectionsOf(workflow)) {
      recordEmitter(links, connection, owners, serviceId);
      recordSubscriber(links, connection, owners);
    }
  }
  return links;
}

// Events have no owner of their own: a service emits one when a workflow connects its endpoint or process to it.
export function serviceEvents(input: ServiceEventsInput): EventRow[] {
  const owners = ownerServiceById(input.palette);
  const { emitters, subscribers } = collectEventLinks(input.workflows, owners, input.serviceId);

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
