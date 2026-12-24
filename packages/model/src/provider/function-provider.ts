import type { Connection, ProjectSpecification, SpecFunction } from "@/types/index.js";
import type { ConnectionProvider } from "./connection-provider.js";
import type { EventProvider } from "./event-provider.js";

// Function provider: the units of work of the services (13.0.0, were processes).
export class FunctionProvider {
  project: ProjectSpecification;
  connectionProvider: ConnectionProvider;
  eventProvider!: EventProvider;
  constructor(project: ProjectSpecification, connectionProvider: ConnectionProvider) {
    this.project = project;
    this.connectionProvider = connectionProvider;
  }

  list(): Record<string, SpecFunction> {
    return this.project.functions ?? {};
  }

  get(functionId: string): SpecFunction {
    const fn = this.project.functions[functionId];
    if (!fn) throw new Error(`Function with ID ${functionId} not found in project`);
    return fn;
  }

  set(functionId: string, fn: SpecFunction): void {
    this.project.functions[functionId] = fn;
  }

  add(functionId: string, fn: SpecFunction): string {
    if (this.exists(fn.name)) throw new Error(`Function with name ${fn.name} already exists in project`);
    if (functionId in this.list()) throw new Error(`Function with ID ${functionId} already exists in project`);
    this.set(functionId, fn);
    return functionId;
  }

  /** What deleting the function takes with it: its connections. Deleting is always allowed; the connections go too. */
  canDelete(functionId: string): {
    canDelete: boolean;
    connectionRefs: Record<string, Connection>;
    message?: string;
  } {
    const connections = this.connectionProvider.findByElement({ type: "function", id: functionId });
    const count = Object.keys(connections).length;
    return { canDelete: true, connectionRefs: connections, ...(count > 0 ? { message: `Deleting the function deletes its ${count} connection(s).` } : {}) };
  }

  delete(functionId: string): void {
    this.connectionProvider.deleteByElement({ type: "function", id: functionId });
    delete this.project.functions[functionId];
  }

  exists(name: string): boolean {
    return Object.values(this.list()).some((fn) => fn.name === name);
  }

  findByName(searchTerm: string): Record<string, SpecFunction> {
    return this.filter((fn) => fn.name.toLowerCase().includes(searchTerm.toLowerCase()));
  }

  findByDescription(searchTerm: string): Record<string, SpecFunction> {
    return this.filter((fn) => fn.description?.toLowerCase().includes(searchTerm.toLowerCase()) ?? false);
  }

  findByService(serviceId: string): Record<string, SpecFunction> {
    return this.filter((fn) => fn.serviceId === serviceId);
  }

  /** The functions connected to an endpoint, in either direction. */
  findByEndpoint(endpointId: string): Record<string, SpecFunction> {
    return this.connectedTo({ type: "endpoint", id: endpointId });
  }

  /** The functions that send or receive an event. */
  findByEvent(eventId: string): Record<string, SpecFunction> {
    return this.connectedTo({ type: "event", id: eventId });
  }

  /** The functions that take or return a data type, or send or receive an event carrying it. */
  findByDataType(dataTypeId: string): Record<string, SpecFunction> {
    const filtered = this.filter((fn) => fn.inputDataTypeId === dataTypeId || fn.outputDataTypeId === dataTypeId);
    for (const eventId of Object.keys(this.eventProvider.findByDatatype(dataTypeId))) Object.assign(filtered, this.findByEvent(eventId));
    return filtered;
  }

  count(): number {
    return Object.keys(this.list()).length;
  }

  countByService(serviceId: string): number {
    return Object.keys(this.findByService(serviceId)).length;
  }

  private filter(keep: (fn: SpecFunction) => boolean): Record<string, SpecFunction> {
    const filtered: Record<string, SpecFunction> = {};
    for (const [id, fn] of Object.entries(this.list())) if (keep(fn)) filtered[id] = fn;
    return filtered;
  }

  private connectedTo(ref: { type: "endpoint" | "event"; id: string }): Record<string, SpecFunction> {
    const filtered: Record<string, SpecFunction> = {};
    for (const connection of Object.values(this.connectionProvider.findByElement(ref)))
      for (const end of [connection.from, connection.to])
        if (end.type === "function" && end.id in this.list()) filtered[end.id] = this.get(end.id);
    return filtered;
  }
}
