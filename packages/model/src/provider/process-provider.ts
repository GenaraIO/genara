import type { Process, ProjectSpecification, Workflow } from "@/types/index.js";
import { isWorkflowProcessElement } from "@/types/index.js";
import { WorkflowProvider } from "./workflow-provider.js";
import { EventProvider } from "./event-provider.js";
import { WorkflowElementProvider } from "./workflow-element-provider.js";

// 1. findByVariables no not needed
// 2. findByDataTypes yes
// 3. findByEndpoints yes
// 4. findByEvents yes
// 4. findByProcesses not needed
// 5. findByServices yes

// Process provider for managing processes within projects
export class ProcessProvider {
  project!: ProjectSpecification;
  eventProvider!: EventProvider;
  workflowProvider!: WorkflowProvider;
  workflowElementProvider!: WorkflowElementProvider;
  constructor(
    project: ProjectSpecification,
    workflowProvider: WorkflowProvider,
  ) {
    this.project = project;
    this.workflowProvider = workflowProvider;
  }

  // List all processes for a project
  list(): Record<string, Process> {
    return this.project.processes ?? {};
  }

  // Get a specific process
  get(processId: string): Process {
    const process = this.project.processes[processId];
    if (!process)
      throw new Error(`Process with ID ${processId} not found in project`);
    return process;
  }

  // Set a process
  set(processId: string, process: Process): void {
    this.project.processes[processId] = process;
  }

  // Add a new process with auto-generated ID
  add(processId: string, process: Process): string {
    if (this.exists(process.name)) {
      throw new Error(
        `Process with name ${process.name} already exists in project`,
      );
    }
    const processes = this.list();
    if (processId in processes) {
      throw new Error(
        `Process with name ${process.name} already exists in project`,
      );
    }

    this.set(processId, process);
    return processId;
  }

  // Delete a process
  delete(processId: string): void {
    if (this.canDelete(processId).canDelete === false) {
      throw new Error(
        `Cannot delete process ${processId} in project: it is referenced by other entities.`,
      );
    }
    delete this.project.processes[processId];
  }

  canDelete(processId: string): {
    canDelete: boolean;
    workflowRefs: Record<string, Workflow>;
    message?: string;
  } {
    const workflows = this.workflowProvider.findByProcess(processId);
    if (Object.keys(workflows).length > 0) {
      return {
        canDelete: false,
        workflowRefs: workflows,
        message: `Process is referenced by ${
          Object.keys(workflows).length
        } user stories.`,
      };
    }
    return { canDelete: true, workflowRefs: {} };
  }
  // Check if process exists
  exists(name: string): boolean {
    const processes = this.list();
    return Object.values(processes).some((process) => process.name === name);
  }

  // Find processes by name (partial match)
  findByName(searchTerm: string): Record<string, Process> {
    const processes = this.list();
    const filtered: Record<string, Process> = {};

    for (const [id, process] of Object.entries(processes)) {
      if (process.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = process;
      }
    }

    return filtered;
  }

  // Find processes by description (partial match)
  findByDescription(searchTerm: string): Record<string, Process> {
    const processes = this.list();
    const filtered: Record<string, Process> = {};

    for (const [id, process] of Object.entries(processes)) {
      if (
        process.description?.toLowerCase().includes(searchTerm.toLowerCase())
      ) {
        filtered[id] = process;
      }
    }

    return filtered;
  }

  // List processes for a specific service
  findByService(serviceId: string): Record<string, Process> {
    const processes = this.list();
    const filtered: Record<string, Process> = {};

    for (const [id, process] of Object.entries(processes)) {
      if (process.serviceId === serviceId) {
        filtered[id] = process;
      }
    }

    return filtered;
  }
  // Find processes connected to a specific endpoint via workflows
  findByEndpoint(endpointId: string): Record<string, Process> {
    const filtered: Record<string, Process> = {};
    const workflows = this.workflowProvider.findByEndpoint(endpointId);
    for (const [workflowId, workflow] of Object.entries(workflows)) {
      const endpointElements = this.workflowElementProvider.findByEndpoint(
        workflowId,
        endpointId,
      );
      for (const connector of Object.values(workflow.connectors)) {
        // Check if the connector is connected to an endpoint element
        if (connector.originId in endpointElements) {
          // endpoint -> process
          const processElement = workflow.elements[connector.destinationId]!;
          if (isWorkflowProcessElement(processElement)) {
            const process = this.get(processElement.processId);
            filtered[processElement.processId] = process;
          }
        } else if (connector.destinationId in endpointElements) {
          // process -> endpoint
          const processElement = workflow.elements[connector.originId]!;
          if (isWorkflowProcessElement(processElement)) {
            const process = this.get(processElement.processId);
            filtered[processElement.processId] = process;
          }
        }
      }
    }

    return filtered;
  }
  // Find processes related to a specific data type
  findByDataType(dataTypeId: string): Record<string, Process> {
    const filtered: Record<string, Process> = {};

    const eventsUsingDataType = this.eventProvider.findByDatatype(dataTypeId);
    for (const eventId of Object.keys(eventsUsingDataType)) {
      const processesUsingEvent = this.findByEvent(eventId);
      Object.assign(filtered, processesUsingEvent);
    }

    return filtered;
  }
  // Find processes related to a specific event
  findByEvent(eventId: string): Record<string, Process> {
    const filtered: Record<string, Process> = {};

    const workflows = this.workflowProvider.findByEvent(eventId);
    for (const [workflowId, workflow] of Object.entries(workflows)) {
      const eventElements = this.workflowElementProvider.findByEvent(
        workflowId,
        eventId,
      );

      for (const connector of Object.values(workflow.connectors)) {
        // Check if the connector is connected to an event element
        if (connector.originId in eventElements) {
          // event -> process
          const processElement = workflow.elements[connector.destinationId]!;
          if (isWorkflowProcessElement(processElement)) {
            const process = this.get(processElement.processId);
            filtered[processElement.processId] = process;
          }
        } else if (connector.destinationId in eventElements) {
          // process -> event
          const processElement = workflow.elements[connector.originId]!;
          if (isWorkflowProcessElement(processElement)) {
            const process = this.get(processElement.processId);
            filtered[processElement.processId] = process;
          }
        }
      }
    }

    return filtered;
  }
  // Get process count
  count(): number {
    return Object.keys(this.list()).length;
  }

  // Get process count for specific service
  countByService(serviceId: string): number {
    return Object.keys(this.findByService(serviceId)).length;
  }
}
