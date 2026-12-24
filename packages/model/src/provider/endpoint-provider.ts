import type {
  Connection,
  Endpoint,
  ParameterLocation,
  ProjectSpecification,
} from "@/types/index.js";
import { effectiveAccess, parameterLocationFields } from "@/types/index.js";
import { DataTypeProvider } from "./datatype-provider.js";
import type { ConnectionProvider } from "./connection-provider.js";

// Endpoint provider for managing API endpoints within projects
export class EndpointProvider {
  project!: ProjectSpecification;
  connectionProvider!: ConnectionProvider;
  dataTypeProvider!: DataTypeProvider;
  constructor(project: ProjectSpecification, connectionProvider: ConnectionProvider) {
    this.project = project;
    this.connectionProvider = connectionProvider;
  }
  // List all endpoints for a project
  list(): Record<string, Endpoint> {
    return this.project.endpoints ?? {};
  }

  // Find endpoints for a specific service
  findByService(serviceId: string): Record<string, Endpoint> {
    const endpoints = this.list();
    const filtered: Record<string, Endpoint> = {};

    for (const [id, endpoint] of Object.entries(endpoints)) {
      if (endpoint.serviceId === serviceId) {
        filtered[id] = endpoint;
      }
    }

    return filtered;
  }

  // Get a specific endpoint
  get(endpointId: string): Endpoint {
    const endpoint = this.project.endpoints[endpointId];
    if (!endpoint)
      throw new Error(`Endpoint with ID ${endpointId} not found in project`);
    return endpoint;
  }

  // Set an endpoint
  set(endpointId: string, endpoint: Endpoint): void {
    this.project.endpoints[endpointId] = endpoint;
  }

  // Add a new endpoint with auto-generated ID
  add(endpointId: string, endpoint: Endpoint): string {
    if (this.exists(endpoint.name, endpoint.method, endpoint.serviceId)) {
      throw new Error(
        `Endpoint with name:${endpoint.name} serviceId:${endpoint.serviceId} and method:${endpoint.method} already exists in project`,
      );
    }

    if (endpointId in this.project.endpoints) {
      throw new Error(
        `Endpoint with endpointId:${endpointId} already exists in project`,
      );
    }
    this.set(endpointId, endpoint);
    return endpointId;
  }

  // Delete an endpoint
  delete(endpointId: string): void {
    const canDeleteResult = this.canDelete(endpointId);
    if (!canDeleteResult.canDelete) {
      throw new Error(
        canDeleteResult.message ||
          `Cannot delete endpoint ${endpointId} in project: it is referenced by other entities.`,
      );
    }
    this.connectionProvider.deleteByElement({ type: "endpoint", id: endpointId });
    delete this.project.endpoints[endpointId];
  }
  /** What deleting the endpoint takes with it: its connections. Deleting is allowed; the connections go too. */
  canDelete(endpointId: string): {
    canDelete: boolean;
    connectionRefs: Record<string, Connection>;
    message?: string;
  } {
    const connections = this.connectionProvider.findByElement({ type: "endpoint", id: endpointId });
    const count = Object.keys(connections).length;
    return { canDelete: true, connectionRefs: connections, ...(count > 0 ? { message: `Deleting the endpoint deletes its ${count} connection(s).` } : {}) };
  }

  // Find endpoints by name (partial match)
  findByName(searchTerm: string): Record<string, Endpoint> {
    const endpoints = this.list();
    const filtered: Record<string, Endpoint> = {};

    for (const [id, endpoint] of Object.entries(endpoints)) {
      if (endpoint.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = endpoint;
      }
    }

    return filtered;
  }
  // Check if endpoint with matching name, method, and service already exists
  exists(name: string, method: string, serviceId: string): boolean {
    const endpoints = this.list();

    for (const [id, endpoint] of Object.entries(endpoints)) {
      if (
        endpoint.serviceId === serviceId &&
        endpoint.name === name &&
        endpoint.method === method
      ) {
        return true;
      }
    }

    return false;
  }
  // Find endpoints by method
  findByMethod(method: string): Record<string, Endpoint> {
    const endpoints = this.list();
    const filtered: Record<string, Endpoint> = {};

    for (const [id, endpoint] of Object.entries(endpoints)) {
      if (endpoint.method.toLowerCase() === method.toLowerCase()) {
        filtered[id] = endpoint;
      }
    }

    return filtered;
  }

  // Get endpoint count for project
  count(): number {
    return Object.keys(this.list()).length;
  }

  // Get endpoint count for specific service
  countByService(serviceId: string): number {
    return Object.keys(this.findByService(serviceId)).length;
  }

  // Get endpoints that use specific data type (input or output)
  findByDataType(dataTypeId: string): Record<string, Endpoint> {
    const endpoints = this.list();
    const filtered: Record<string, Endpoint> = {};

    for (const [id, endpoint] of Object.entries(endpoints)) {
      const dataTypeIds = this.dataTypeProvider.findByEndpoint(id);
      if (dataTypeId in dataTypeIds) {
        filtered[id] = endpoint;
      }
    }

    return filtered;
  }
  // Get endpoints that send a specific event
  findByEvent(eventId: string): Record<string, Endpoint> {
    const filtered: Record<string, Endpoint> = {};
    for (const connection of Object.values(this.connectionProvider.findByElement({ type: "event", id: eventId })))
      if (connection.from.type === "endpoint" && connection.to.type === "event" && connection.from.id in this.list())
        filtered[connection.from.id] = this.get(connection.from.id);
    return filtered;
  }
  deleteByService(serviceId: string): void {
    for (const endpointId of Object.keys(this.findByService(serviceId))) this.delete(endpointId);
  }
  /** The endpoints of other services the service may call, as its connections allow. */
  findAccessibleEndpointsForService(serviceId: string): Record<string, Endpoint> {
    const filtered: Record<string, Endpoint> = {};
    for (const call of effectiveAccess(this.project).calls)
      if (call.actorType === "SERVICE" && call.actorRef === serviceId && call.endpointId in this.list())
        filtered[call.endpointId] = this.get(call.endpointId);
    return filtered;
  }
  /** The endpoints connected to a function, in either direction. */
  findByFunction(functionId: string): Record<string, Endpoint> {
    const filtered: Record<string, Endpoint> = {};
    for (const connection of Object.values(this.connectionProvider.findByElement({ type: "function", id: functionId })))
      for (const end of [connection.from, connection.to])
        if (end.type === "endpoint" && end.id in this.list()) filtered[end.id] = this.get(end.id);
    return filtered;
  }

  // Find endpoints that have a datatype configured at the given parameter location
  findByParameterLocation(
    location: ParameterLocation,
  ): Record<string, Endpoint> {
    const field = parameterLocationFields[location];
    const filtered: Record<string, Endpoint> = {};
    for (const [id, endpoint] of Object.entries(this.list())) {
      if (endpoint[field]) {
        filtered[id] = endpoint;
      }
    }
    return filtered;
  }

  // Find endpoints referencing a datatype at any parameter location
  findByParameterDataType(dataTypeId: string): Record<string, Endpoint> {
    const filtered: Record<string, Endpoint> = {};
    for (const [id, endpoint] of Object.entries(this.list())) {
      for (const field of Object.values(parameterLocationFields)) {
        if (endpoint[field] === dataTypeId) {
          filtered[id] = endpoint;
          break;
        }
      }
    }
    return filtered;
  }
}
