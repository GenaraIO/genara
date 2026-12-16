import { EndpointProvider } from "./endpoint-provider.js";
import { ProcessProvider } from "./process-provider.js";
import {
  isWorkflowEventElement,
  type Event,
  type ProjectSpecification,
  type Workflow,
} from "@/types/index.js";
import { WorkflowProvider } from "./workflow-provider.js";
import { WorkflowElementProvider } from "./workflow-element-provider.js";
// 1. findByVariables no not needed
// 2. findByDataTypes yes
// 3. findByEndpoints yes
// 4. findByEvents no not needed
// 4. findByProcesses yes
// 5. findByServices yes
// Event provider for managing events within projects
export class EventProvider {
  project!: ProjectSpecification;
  endpointProvider!: EndpointProvider;
  workflowProvider!: WorkflowProvider;
  processProvider!: ProcessProvider;
  workflowElementProvider!: WorkflowElementProvider;
  constructor(
    project: ProjectSpecification,
    endpointProvider: EndpointProvider,
    workflowProvider: WorkflowProvider,
    processProvider: ProcessProvider,
    workflowElementProvider: WorkflowElementProvider,
  ) {
    this.project = project;
    this.endpointProvider = endpointProvider;
    this.workflowProvider = workflowProvider;
    this.processProvider = processProvider;
    this.workflowElementProvider = workflowElementProvider;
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

  // Delete an event
  delete(eventId: string): void {
    const canDeleteResult = this.canDelete(eventId);
    if (!canDeleteResult.canDelete) {
      throw new Error(
        canDeleteResult.message ||
          `Cannot delete event ${eventId} in project: it is referenced by other entities.`,
      );
    }
    delete this.project.events[eventId];
  }
  // Check if event can be deleted
  canDelete(eventId: string): {
    canDelete: boolean;
    workflowRefs: Record<string, Workflow>;
    message?: string;
  } {
    const workflows = this.workflowProvider.findByEvent(eventId);
    if (Object.keys(workflows).length > 0) {
      return {
        canDelete: false,
        workflowRefs: workflows,
        message: `Event is referenced by ${
          Object.keys(workflows).length
        } user stories.`,
      };
    }
    return { canDelete: true, workflowRefs: {} };
  }
  // List events for a specific service
  findByService(serviceId: string): Record<string, Event> {
    // 1. serviceId emits events +
    // 2. events that triggers as process where {process.service == serviceId}
    // 3. events that are emitted by a process where {process.service == serviceId}

    const filtered: Record<string, Event> = {};
    const processes = this.processProvider.findByService(serviceId);
    for (const processId of Object.keys(processes)) {
      const events = this.findByProcess(processId);
      Object.assign(filtered, events);
    }

    const endpoints = this.endpointProvider.findByService(serviceId);
    for (const endpointId of Object.keys(endpoints)) {
      const events = this.findByEndpoint(endpointId);
      Object.assign(filtered, events);
    }

    return filtered;
  }
  findByEndpoint(endpointId: string): Record<string, Event> {
    const workflows = this.workflowProvider.findByEndpoint(endpointId);

    const filtered: Record<string, Event> = {};

    for (const [workflowId, workflow] of Object.entries(workflows)) {
      const endpointElements = this.workflowElementProvider.findByEndpoint(
        workflowId,
        endpointId,
      );
      // which events are triggered by the endpoints
      for (const connector of Object.values(workflow.connectors)) {
        if (connector.originId in endpointElements) {
          // endpoint -> event
          const element = workflow.elements[connector.destinationId]!;
          if (isWorkflowEventElement(element)) {
            const event = this.get(element.eventId);
            filtered[element.eventId] = event;
          }
        }
      }
    }
    return filtered;
  }
  findByProcess(processId: string): Record<string, Event> {
    const workflows = this.workflowProvider.findByProcess(processId);

    const filtered: Record<string, Event> = {};

    for (const [workflowId, workflow] of Object.entries(workflows)) {
      const processElements = this.workflowElementProvider.findByProcess(
        workflowId,
        processId,
      );

      for (const connector of Object.values(workflow.connectors)) {
        // which events are triggered by the process
        if (connector.originId in processElements) {
          // process -> event
          const element = workflow.elements[connector.destinationId]!;
          if (isWorkflowEventElement(element)) {
            const event = this.get(element.eventId);
            filtered[element.eventId] = event;
          }
        } else if (connector.destinationId in processElements) {
          // event -> process
          const element = workflow.elements[connector.originId]!;
          if (isWorkflowEventElement(element)) {
            const event = this.get(element.eventId);
            filtered[element.eventId] = event;
          }
        }
      }
    }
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
