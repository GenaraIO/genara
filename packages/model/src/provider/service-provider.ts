import type {
  Process,
  Service,
  Workflow,
  Event,
  ProjectSpecification,
} from "@/types/index.js";
import { AccessControlEntryProvider } from "./access-control-entry-provider.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { EventProvider } from "./event-provider.js";
import { ProcessProvider } from "./process-provider.js";
import { WorkflowProvider } from "./workflow-provider.js";

// 1. findByVariables yes
// 2. findByDataTypes yes
// 3. findByEndpoints not needed
// 4. findByEvents yes
// 4. findByProcesses not needed
// 5. findByServices yes

// Service provider for managing services within projects
export class ServiceProvider {
  // List all services for a project
  project!: ProjectSpecification;
  accessControlEntryProvider!: AccessControlEntryProvider;
  workflowProvider!: WorkflowProvider;
  endpointProvider!: EndpointProvider;
  eventProvider!: EventProvider;
  processProvider!: ProcessProvider;
  constructor(
    project: ProjectSpecification,
    accessControlEntryProvider: AccessControlEntryProvider,
    workflowProvider: WorkflowProvider,
    endpointProvider: EndpointProvider,
    eventProvider: EventProvider,
    processProvider: ProcessProvider,
  ) {
    this.project = project;
    this.accessControlEntryProvider = accessControlEntryProvider;
    this.workflowProvider = workflowProvider;
    this.endpointProvider = endpointProvider;
    this.eventProvider = eventProvider;
    this.processProvider = processProvider;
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

  // Delete a service
  delete(serviceId: string): void {
    if (this.canDelete(serviceId).canDelete === false) {
      throw new Error(
        `Cannot delete service ${serviceId} in project: it is referenced by other entities.`,
      );
    }
    delete this.project.services[serviceId];
    this.endpointProvider.deleteByService(serviceId);
    this.accessControlEntryProvider.deleteServiceEntries(serviceId);
  }
  canDelete(serviceId: string): {
    canDelete: boolean;
    workflowRefs: Record<string, Workflow>;
    eventRefs: Record<string, Event>;
    processRefs: Record<string, Process>;
    message?: string;
  } {
    const workflows = this.workflowProvider.findByName(serviceId);
    const events = this.eventProvider.findByService(serviceId);
    const processes = this.processProvider.findByService(serviceId);

    if (
      Object.keys(workflows).length +
        Object.keys(events).length +
        Object.keys(processes).length >
      0
    ) {
      return {
        canDelete: false,
        workflowRefs: workflows,
        eventRefs: events,
        processRefs: processes,
        message: `Service is referenced by ${
          Object.keys(workflows).length
        } workflows and ${Object.keys(events).length} events and ${
          Object.keys(processes).length
        } processes.`,
      };
    }

    return {
      canDelete: true,
      workflowRefs: {},
      eventRefs: {},
      processRefs: {},
    };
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
  // Get services that have variables with specific name
  findByService(serviceId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    const processes = this.processProvider.findByService(serviceId);
    const endpoints = this.endpointProvider.findByService(serviceId);
    for (const process of Object.values(processes)) {
      // A job's process belongs to no service.
      if (process.serviceId)
        filtered[process.serviceId] = this.get(process.serviceId);
    }
    for (const endpoint of Object.values(endpoints)) {
      const service = this.get(endpoint.serviceId);
      filtered[endpoint.serviceId] = service;
    }
    delete filtered[serviceId];
    return filtered;
  }
  // Get service ID for a data type
  findByDataType(dataTypeId: string): Record<string, Service> {
    const filtered: Record<string, Service> = {};
    const endpoints = this.endpointProvider.findByDataType(dataTypeId);
    for (const endpoint of Object.values(endpoints)) {
      const service = this.get(endpoint.serviceId);
      filtered[endpoint.serviceId] = service;
    }
    const processes = this.processProvider.findByDataType(dataTypeId);
    for (const process of Object.values(processes)) {
      // A job's process belongs to no service.
      if (process.serviceId)
        filtered[process.serviceId] = this.get(process.serviceId);
    }

    return filtered;
  }
  // Get services that are associated with an event
  findByEvent(eventId: string): Record<string, Service> {
    const services: Record<string, Service> = {};
    const processes = this.processProvider.findByEvent(eventId);
    for (const process of Object.values(processes)) {
      if (process.serviceId)
        services[process.serviceId] = this.get(process.serviceId);
    }
    const endpoints = this.endpointProvider.findByEvent(eventId);
    for (const endpoint of Object.values(endpoints)) {
      const service = this.get(endpoint.serviceId);
      services[endpoint.serviceId] = service;
    }
    return services;
  }

  // Get all services allowed to access an endpoint — named-actor entries (e.g. "World") are
  // deliberately excluded here, since they have no Service to return; see
  // AccessControlEntryProvider.findByActor for the actor-agnostic form.
  findAllowedServicesForEndpoint(endpointId: string): Record<string, Service> {
    const entries = this.accessControlEntryProvider.findByEndpoint(endpointId);
    let filtered: Record<string, Service> = {};
    for (const entry of Object.values(entries)) {
      if (entry.allowed && entry.actorType === "SERVICE") {
        filtered[entry.actorRef] = this.get(entry.actorRef);
      }
    }
    return filtered;
  }
}
