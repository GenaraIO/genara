import type {
  Endpoint,
  ParameterLocation,
  ProjectSpecification,
  Workflow,
} from "@/types/index.js";
import { WorkflowProvider } from "./workflow-provider.js";
import { AccessControlEntryProvider } from "./access-control-entry-provider.js";
import { DataTypeProvider } from "./datatype-provider.js";
import {
  isWorkflowEndpointElement,
  parameterLocationFields,
} from "@/types/index.js";
import { WorkflowElementProvider } from "./workflow-element-provider.js";

// 1. findByVariables no not needed
// 2. findByDataTypes yes
// 3. findByEndpoints not needed
// 4. findByEvents yes
// 4. findByProcesses yes
// 5. findByServices yes

// Endpoint provider for managing API endpoints within projects
export class EndpointProvider {
  project!: ProjectSpecification;
  accessControlEntryProvider!: AccessControlEntryProvider;
  dataTypeProvider!: DataTypeProvider;
  workflowProvider!: WorkflowProvider;
  workflowElementProvider!: WorkflowElementProvider;
  constructor(
    project: ProjectSpecification,
    accessControlEntryProvider: AccessControlEntryProvider,
    workflowProvider: WorkflowProvider,
  ) {
    this.project = project;
    this.accessControlEntryProvider = accessControlEntryProvider;
    this.workflowProvider = workflowProvider;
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
    this.accessControlEntryProvider.deleteEndpointEntries(endpointId);

    delete this.project.endpoints[endpointId];
  }
  canDelete(endpointId: string): {
    canDelete: boolean;
    workflowRefs: Record<string, Workflow>;
    message?: string;
  } {
    const workflows = this.workflowProvider.findByEndpoint(endpointId);
    if (Object.keys(workflows).length > 0) {
      return {
        canDelete: false,
        workflowRefs: workflows,
        message: `Endpoint is referenced by ${
          Object.keys(workflows).length
        } user stories.`,
      };
    }
    return { canDelete: true, workflowRefs: {} };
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
  // Get endpoints that emit a specific event
  findByEvent(eventId: string): Record<string, Endpoint> {
    const filtered: Record<string, Endpoint> = {};
    const events = this.workflowProvider.findByEvent(eventId);
    for (const [workflowId, workflow] of Object.entries(events)) {
      const eventElements = this.workflowElementProvider.findByEvent(
        workflowId,
        eventId,
      );
      for (const connector of Object.values(workflow.connectors)) {
        if (connector.destinationId in eventElements) {
          // endpoint -> event
          const endpointElement = workflow.elements[connector.originId]!;
          if (isWorkflowEndpointElement(endpointElement)) {
            const endpoint = this.get(endpointElement.endpointId);
            filtered[endpointElement.endpointId] = endpoint;
          }
        }
      }
    }
    return filtered;
  }
  deleteByService(serviceId: string): void {
    const endpoints = this.findByService(serviceId);
    for (const endpointId of Object.keys(endpoints)) {
      this.delete(endpointId);
    }
  }
  // Get all endpoints accessible by a service
  findAccessibleEndpointsForService(
    serviceId: string,
  ): Record<string, Endpoint> {
    const entries = this.accessControlEntryProvider.findByService(serviceId);
    const filtered: Record<string, Endpoint> = {};

    for (const entry of Object.values(entries)) {
      if (entry.allowed) {
        const endpoint = this.get(entry.endpointId);
        if (endpoint.serviceId !== serviceId)
          throw new Error("Inconsistent data. This should never happen.");
        filtered[entry.endpointId] = endpoint;
      }
    }
    return filtered;
  }
  // Get all endpoints accessible by a service
  findByProcess(processId: string): Record<string, Endpoint> {
    const workflows = this.workflowProvider.findByProcess(processId);

    const filtered: Record<string, Endpoint> = {};

    for (const [workflowId, workflow] of Object.entries(workflows)) {
      const processElements = this.workflowElementProvider.findByProcess(
        workflowId,
        processId,
      );

      for (const connector of Object.values(workflow.connectors)) {
        if (connector.originId in processElements) {
          // process -> endpoint
          const endpointElement = workflow.elements[connector.destinationId]!;
          if (isWorkflowEndpointElement(endpointElement)) {
            const endpoint = this.get(endpointElement.endpointId);
            filtered[endpointElement.endpointId] = endpoint;
          }
        } else if (connector.destinationId in processElements) {
          // endpoint -> process
          const endpointElement = workflow.elements[connector.originId]!;
          if (isWorkflowEndpointElement(endpointElement)) {
            const endpoint = this.get(endpointElement.endpointId);
            filtered[endpointElement.endpointId] = endpoint;
          }
        }
      }
    }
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
