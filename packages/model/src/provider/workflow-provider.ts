import type { Workflow } from "@/types/workflow.js";
import {
  isWorkflowProcessElement,
  isWorkflowEndpointElement,
  isWorkflowEventElement,
  type ProjectSpecification,
} from "@/types/index.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { ProcessProvider } from "./process-provider.js";

// 1. findByVariables no not needed
// 2. findByDataTypes no not needed
// 3. findByEndpoints yes
// 4. findByEvents yes
// 4. findByProcesses yes
// 5. findByServices yes

// Workflow provider for managing business process workflows within projects
export class WorkflowProvider {
  endpointProvider!: EndpointProvider;
  processProvider!: ProcessProvider;
  project!: ProjectSpecification;
  constructor(project: ProjectSpecification) {
    this.project = project;
  }
  // List all workflows for a project
  list(): Record<string, Workflow> {
    return this.project.workflows ?? {};
  }

  // Get a specific workflow
  get(workflowId: string): Workflow {
    let workflow = this.project.workflows[workflowId];

    if (!workflow)
      throw new Error(`Workflow with ID ${workflowId} not found in project`);
    return workflow;
  }

  // Set a workflow
  set(workflowId: string, workflow: Workflow): void {
    this.project.workflows[workflowId] = workflow;
  }

  // Add a new workflow with auto-generated ID
  add(workflowId: string, workflow: Workflow): string {
    if (this.exists(workflow.name))
      throw Error(
        `Workflow with name ${workflow.name} already exists in project`,
      );
    const workflows = this.list();
    if (workflowId in workflows)
      throw new Error(
        `Workflow with id ${workflowId} already exists in project`,
      );
    this.set(workflowId, workflow);
    return workflowId;
  }

  // Delete a workflow
  delete(workflowId: string): void {
    delete this.project.workflows[workflowId];
    // Also delete from legacy location
  }

  // Check if workflow exists
  exists(name: string): boolean {
    const matches = this.findByName(name);
    return Object.entries(matches).length > 0;
  }

  // Find workflows by name (partial match)
  findByName(searchTerm: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      if (workflow.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = workflow;
      }
    }
    return filtered;
  }

  // Find workflows by description (partial match)
  findByDescription(searchTerm: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      if (
        workflow.description?.toLowerCase().includes(searchTerm.toLowerCase())
      ) {
        filtered[id] = workflow;
      }
    }

    return filtered;
  }

  // Get workflow count
  count(): number {
    return Object.keys(this.list()).length;
  }

  // Find workflows that involve a specific service
  findByService(serviceId: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      // Check if any element references this service
      for (const element of Object.values(workflow.elements)) {
        if (isWorkflowProcessElement(element)) {
          const process = this.processProvider.get(element.processId);
          if (process.serviceId === serviceId) {
            filtered[id] = workflow;
            break;
          }
        } else if (isWorkflowEndpointElement(element)) {
          const endpoint = this.endpointProvider.get(element.endpointId);
          if (endpoint.serviceId === serviceId) {
            filtered[id] = workflow;
            break;
          }
        }
      }
    }

    return filtered;
  }
  findByEndpoint(endpointId: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      // Check if any element references this endpoint
      const hasEndpointInElements = Object.values(workflow.elements).some(
        (element) =>
          isWorkflowEndpointElement(element) &&
          element.endpointId === endpointId,
      );
      if (hasEndpointInElements) {
        filtered[id] = workflow;
      }
    }

    return filtered;
  }
  findByEvent(eventId: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      // Check if any element references this event
      const hasEventInElements = Object.values(workflow.elements).some(
        (element) =>
          isWorkflowEventElement(element) && element.eventId === eventId,
      );

      if (hasEventInElements) {
        filtered[id] = workflow;
      }
    }

    return filtered;
  }
  findByProcess(processId: string): Record<string, Workflow> {
    const workflows = this.list();
    const filtered: Record<string, Workflow> = {};

    for (const [id, workflow] of Object.entries(workflows)) {
      // Check if any element references this endpoint
      const hasProcessInElements = Object.values(workflow.elements).some(
        (element) =>
          isWorkflowProcessElement(element) && element.processId === processId,
      );
      if (hasProcessInElements) {
        filtered[id] = workflow;
      }
    }

    return filtered;
  }
}
