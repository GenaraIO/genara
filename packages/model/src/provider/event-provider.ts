import type { EndpointProvider } from "./endpoint-provider.js";
import type { FunctionProvider } from "./function-provider.js";
import type { ConnectionProvider } from "./connection-provider.js";
import type { Connection, Event, ProjectSpecification } from "@/types/index.js";

// Event provider for managing events within projects
export class EventProvider {
  project!: ProjectSpecification;
  endpointProvider!: EndpointProvider;
  functionProvider!: FunctionProvider;
  connectionProvider!: ConnectionProvider;
  constructor(
    project: ProjectSpecification,
    endpointProvider: EndpointProvider,
    functionProvider: FunctionProvider,
    connectionProvider: ConnectionProvider,
  ) {
    this.project = project;
    this.endpointProvider = endpointProvider;
    this.functionProvider = functionProvider;
    this.connectionProvider = connectionProvider;
  }
  // List all events for a project
  list(): Record<string, Event> {
    return this.project.events ?? {};
  }

  // Get a specific event
  get(eventId: string): Event {
    const event = this.project.events[eventId];
    if (!event)
      throw new Error(`Event with ID ${eventId} not found in project`);
    return event;
  }

  // Set an event
  set(eventId: string, event: Event): void {
    this.project.events[eventId] = event;
  }

  // Add a new event with auto-generated ID
  add(eventId: string, event: Event): string {
    if (this.exists(event.name))
      throw new Error(
        `An Event with name ${event.name} already exists in project ${event.name}`,
      );
    const events = this.list();

    if (eventId in events)
      throw new Error(`An event with id ${eventId} already exists in project`);
    this.set(eventId, event);
    return eventId;
  }

  // Delete an event and its connections
  delete(eventId: string): void {
    this.connectionProvider.deleteByElement({ type: "event", id: eventId });
    delete this.project.events[eventId];
  }
  /** What deleting the event takes with it: its connections. Deleting is allowed; the connections go too. */
  canDelete(eventId: string): {
    canDelete: boolean;
    connectionRefs: Record<string, Connection>;
    message?: string;
  } {
    const connections = this.connectionProvider.findByElement({ type: "event", id: eventId });
    const count = Object.keys(connections).length;
    return { canDelete: true, connectionRefs: connections, ...(count > 0 ? { message: `Deleting the event deletes its ${count} connection(s).` } : {}) };
  }
  /** The events a service sends or receives, through its endpoints and functions. */
  findByService(serviceId: string): Record<string, Event> {
    const filtered: Record<string, Event> = {};
    for (const functionId of Object.keys(this.functionProvider.findByService(serviceId))) Object.assign(filtered, this.findByFunction(functionId));
    for (const endpointId of Object.keys(this.endpointProvider.findByService(serviceId))) Object.assign(filtered, this.findByEndpoint(endpointId));
    return filtered;
  }
  /** The events an endpoint sends or receives. */
  findByEndpoint(endpointId: string): Record<string, Event> {
    return this.connectedTo({ type: "endpoint", id: endpointId });
  }
  /** The events a function sends or receives. */
  findByFunction(functionId: string): Record<string, Event> {
    return this.connectedTo({ type: "function", id: functionId });
  }
  private connectedTo(ref: { type: "endpoint" | "function"; id: string }): Record<string, Event> {
    const filtered: Record<string, Event> = {};
    for (const connection of Object.values(this.connectionProvider.findByElement(ref)))
      for (const end of [connection.from, connection.to])
        if (end.type === "event" && end.id in this.list()) filtered[end.id] = this.get(end.id);
    return filtered;
  }
  findByDatatype(dataTypeId: string): Record<string, Event> {
    const filtered: Record<string, Event> = {};

    for (const [eventId, event] of Object.entries(this.project.events)) {
      if (event.payloadDataTypeId === dataTypeId) {
        filtered[eventId] = event;
      }
    }
    return filtered;
  }

  // Check if event exists
  exists(name: string): boolean {
    return Object.entries(this.findByName(name)).length > 0;
  }

  // Find events by name (partial match)
  findByName(searchTerm: string): Record<string, Event> {
    const events = this.list();
    const filtered: Record<string, Event> = {};

    for (const [id, event] of Object.entries(events)) {
      if (event.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = event;
      }
    }

    return filtered;
  }

  // Get event count
  count(): number {
    return Object.keys(this.list()).length;
  }
}
