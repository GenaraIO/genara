import type {
  Event,
  ProjectSpecification,
  Service,
  SpecFunction,
} from "@/types/index.js";
import { effectiveAccess, ownerServiceOf } from "@/types/index.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { EventProvider } from "./event-provider.js";
import { FunctionProvider } from "./function-provider.js";
import type { ConnectionProvider } from "./connection-provider.js";

// Service provider for managing services within projects
export class ServiceProvider {
  project!: ProjectSpecification;
  connectionProvider!: ConnectionProvider;
  endpointProvider!: EndpointProvider;
  eventProvider!: EventProvider;
  functionProvider!: FunctionProvider;
  constructor(
    project: ProjectSpecification,
    connectionProvider: ConnectionProvider,
    endpointProvider: EndpointProvider,
    eventProvider: EventProvider,
    functionProvider: FunctionProvider,
  ) {
    this.project = project;
    this.connectionProvider = connectionProvider;
    this.endpointProvider = endpointProvider;
    this.eventProvider = eventProvider;
    this.functionProvider = functionProvider;
  }
  list(): Record<string, Service> {
    return this.project.services ?? {};
  }

  // Get a specific service
  get(serviceId: string): Service {
    const service = this.project.services[serviceId];
    if (!service)
      throw new Error(`Service with ID ${serviceId} not found in project`);
    return service;
  }

  // Set a service
  set(serviceId: string, service: Service): void {
    this.project.services[serviceId] = service;
  }

  // Add a new service with auto-generated ID
  add(serviceId: string, service: Service): string {
    if (this.exists(service.name))
      throw new Error(
        `Service with name ${service.name} already exists in project`,
      );
    this.set(serviceId, service);
    return serviceId;
  }

  // Delete a service: its endpoints (and their connections) go with it, and it leaves its workload.
  delete(serviceId: string): void {
    const check = this.canDelete(serviceId);
    if (!check.canDelete)
      throw new Error(check.message ?? `Cannot delete service ${serviceId} in project: it is referenced by other entities.`);
    this.endpointProvider.deleteByService(serviceId);
    for (const [id, workload] of Object.entries(this.project.workloads ?? {})) {
      workload.serviceIds = workload.serviceIds.filter((each) => each !== serviceId);
      if (workload.serviceIds.length === 0) delete this.project.workloads![id];
    }
    delete this.project.services[serviceId];
  }
  /** A service that still has functions cannot be deleted: they belong to it. */
  canDelete(serviceId: string): {
    canDelete: boolean;
    functionRefs: Record<string, SpecFunction>;
    message?: string;
  } {
    const functions = this.functionProvider.findByService(serviceId);
    const count = Object.keys(functions).length;
    return count > 0
      ? { canDelete: false, functionRefs: functions, message: `Service has ${count} function(s).` }
      : { canDelete: true, functionRefs: {} };
  }
  // Check if service exists
  exists(name: string): boolean {
    return Object.entries(this.findByName(name)).length > 0;
  }

  // Find services by name (partial match)
  findByName(searchTerm: string): Record<string, Service> {
    const services = this.list();
    const filtered: Record<string, Service> = {};

    for (const [id, service] of Object.entries(services)) {
      if (service.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = service;
      }
    }

    return filtered;
  }

  // Get service count
  count(): number {
    return Object.keys(this.list()).length;
  }

  // Get services that have variables with specific name
  findByVariable(variableId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    const varId = variableId;
    for (const { serviceId, variableId } of Object.values(
      this.project.variableServiceAssociations,
    )) {
      if (varId !== variableId) continue;

      const service = this.get(serviceId);
      filtered[serviceId] = service;
    }

    return filtered;
  }
  /** The other services a service is connected to, in either direction, through its endpoints and functions. */
  findByService(serviceId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    for (const { from, to } of Object.values(this.connectionProvider.list())) {
      const ends = [ownerServiceOf(from, this.project), ownerServiceOf(to, this.project)];
      if (!ends.includes(serviceId)) continue;
      for (const other of ends) if (other && other !== serviceId && other in this.list()) filtered[other] = this.get(other);
    }
    return filtered;
  }
  // Get the services whose endpoints or functions use a data type
  findByDataType(dataTypeId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    for (const endpoint of Object.values(this.endpointProvider.findByDataType(dataTypeId)))
      filtered[endpoint.serviceId] = this.get(endpoint.serviceId);
    for (const fn of Object.values(this.functionProvider.findByDataType(dataTypeId)))
      if (fn.serviceId in this.list()) filtered[fn.serviceId] = this.get(fn.serviceId);
    return filtered;
  }
  // Get the services that send or receive an event
  findByEvent(eventId: string): Record<string, Service> {
    const services: Record<string, Service> = {};
    for (const fn of Object.values(this.functionProvider.findByEvent(eventId)))
      if (fn.serviceId in this.list()) services[fn.serviceId] = this.get(fn.serviceId);
    for (const { from, to } of Object.values(this.connectionProvider.findByElement({ type: "event", id: eventId })))
      for (const end of [from, to])
        if (end.type === "endpoint") {
          const owner = ownerServiceOf(end, this.project);
          if (owner && owner in this.list()) services[owner] = this.get(owner);
        }
    return services;
  }

  /** The services allowed to call an endpoint; actors have no service and are left out. */
  findAllowedServicesForEndpoint(endpointId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    for (const call of effectiveAccess(this.project).calls)
      if (call.endpointId === endpointId && call.actorType === "SERVICE" && call.actorRef in this.list())
        filtered[call.actorRef] = this.get(call.actorRef);
    return filtered;
  }
}
