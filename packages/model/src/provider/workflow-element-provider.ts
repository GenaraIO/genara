// 1. findByVariables no not needed
// 2. findByDataTypes no not needed
// 3. findByEndpoints yes
// 4. findByEvents yes
// 4. findByProcesses yes
// 5. findByServices yes

import type { WorkflowElement } from "@/types/workflow-element.js";
import { isWorkflowCronJobElement } from "@/types/workflow-cron-job-element.js";

import { EndpointProvider } from "./endpoint-provider.js";
import { ProcessProvider } from "./process-provider.js";

import { WorkflowProvider } from "./workflow-provider.js";
import { WorkflowConnectorProvider } from "./workflow-connector-provider.js";
import { isWorkflowEndpointElement } from "@/types/workflow-endpoint-element.js";
import { isWorkflowEventElement } from "@/types/workflow-event-element.js";
import { isWorkflowProcessElement } from "@/types/workflow-process-element.js";

// Workflow element provider for managing workflow elements within projects
export class WorkflowElementProvider {
  endpointProvider!: EndpointProvider;
  processProvider!: ProcessProvider;
  workflowProvider!: WorkflowProvider;
  workflowConnectorProvider!: WorkflowConnectorProvider;
  constructor(
    endpointProvider: EndpointProvider,
    processProvider: ProcessProvider,
    workflowProvider: WorkflowProvider,
    workflowConnectorProvider: WorkflowConnectorProvider,
  ) {
    this.endpointProvider = endpointProvider;
    this.processProvider = processProvider;
    this.workflowProvider = workflowProvider;
    this.workflowConnectorProvider = workflowConnectorProvider;
  }

  // Add element to workflow
  add(
    workflowId: string,
    workflowElementId: string,
    element: WorkflowElement,
  ): void {
    const workflow = this.workflowProvider.get(workflowId);
    if (workflowElementId in workflow.elements) {
      throw new Error(
        "ID collision occurred while adding workflow element. Really unlucky try again.",
      );
    }
    workflow.elements[workflowElementId] = element;
  }
  findByEndpoint(
    workflowId: string,
    endpointId: string,
  ): Record<string, WorkflowElement> {
    const workflow = this.workflowProvider.get(workflowId);
    const filtered: Record<string, WorkflowElement> = {};
    for (const [id, element] of Object.entries(workflow.elements)) {
      if (
        isWorkflowEndpointElement(element) &&
        element.endpointId === endpointId
      ) {
        filtered[id] = element;
      }
    }
    return filtered;
  }
  findByEvent(
    workflowId: string,
    eventId: string,
  ): Record<string, WorkflowElement> {
    const workflow = this.workflowProvider.get(workflowId);
    const filtered: Record<string, WorkflowElement> = {};
    for (const [id, element] of Object.entries(workflow.elements)) {
      if (isWorkflowEventElement(element) && element.eventId === eventId) {
        filtered[id] = element;
      }
    }
    return filtered;
  }
  findByCronJob(
    workflowId: string,
    cronJobId: string,
  ): Record<string, WorkflowElement> {
    const workflow = this.workflowProvider.get(workflowId);
    const filtered: Record<string, WorkflowElement> = {};
    for (const [id, element] of Object.entries(workflow.elements)) {
      if (
        isWorkflowCronJobElement(element) &&
        element.cronJobId === cronJobId
      ) {
        filtered[id] = element;
      }
    }
    return filtered;
  }
  findByProcess(
    workflowId: string,
    processId: string,
  ): Record<string, WorkflowElement> {
    const workflow = this.workflowProvider.get(workflowId);
    const filtered: Record<string, WorkflowElement> = {};
    for (const [id, element] of Object.entries(workflow.elements)) {
      if (
        isWorkflowProcessElement(element) &&
        element.processId === processId
      ) {
        filtered[id] = element;
      }
    }
    return filtered;
  }
  findByService(
    workflowId: string,
    serviceId: string,
  ): Record<string, WorkflowElement> {
    const endpoints = this.endpointProvider.findByService(serviceId);
    const processes = this.processProvider.findByService(serviceId);
    const filtered: Record<string, WorkflowElement> = {};
    for (const endpointId of Object.keys(endpoints)) {
      const elements = this.findByEndpoint(workflowId, endpointId);
      Object.assign(filtered, elements);
    }
    for (const processId of Object.keys(processes)) {
      const elements = this.findByProcess(workflowId, processId);
      Object.assign(filtered, elements);
    }
    return filtered;
  }

  // Remove element by ID
  remove(workflowId: string, workflowElementId: string): void {
    const workflow = this.workflowProvider.get(workflowId);
    delete workflow.elements[workflowElementId];
    const connections = Object.entries(workflow.connectors).filter(
      ([_, conn]) => {
        return (
          conn.destinationId === workflowElementId ||
          conn.originId === workflowElementId
        );
      },
    );
    for (const [connId] of connections) {
      this.workflowConnectorProvider.remove(workflowId, connId);
    }
  }
}
