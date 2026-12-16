import { EndpointProvider } from "./endpoint-provider.js";
import { ProcessProvider } from "./process-provider.js";
import { WorkflowProvider } from "./workflow-provider.js";
import type { ProjectSpecification, WorkflowConnector } from "@/types/index.js";

// 1. findByVariables no not needed
// 2. findByDataTypes no not needed
// 3. findByEndpoints yes
// 4. findByEvents yes
// 4. findByProcesses yes
// 5. findByServices yes

// Workflow connector provider for managing workflow connectors within projects
export class WorkflowConnectorProvider {
  endpointProvider!: EndpointProvider;
  processProvider!: ProcessProvider;
  workflowProvider!: WorkflowProvider;
  constructor(
    endpointProvider: EndpointProvider,
    processProvider: ProcessProvider,
    workflowProvider: WorkflowProvider,
  ) {
    this.endpointProvider = endpointProvider;
    this.processProvider = processProvider;
    this.workflowProvider = workflowProvider;
  }

  // Add connector to workflow
  add(
    workflowId: string,
    connectorId: string,
    connector: WorkflowConnector,
  ): void {
    const workflow = this.workflowProvider.get(workflowId);
    if (connectorId in workflow.connectors) {
      throw new Error(
        "ID collision occurred while adding workflow connector. Really unlucky try again.",
      );
    }

    workflow.connectors[connectorId] = connector;
    this.workflowProvider.set(workflowId, workflow);
  }

  // Remove connector by ID
  remove(workflowId: string, workflowConnectorId: string): void {
    const workflow = this.workflowProvider.get(workflowId);
    delete workflow.connectors[workflowConnectorId];
  }
}
