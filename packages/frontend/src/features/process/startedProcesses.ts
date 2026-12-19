import type { WorkflowResponse } from "@core/schemas/workflow";

/** The ids of the processes each job starts: every arrow from a job element to a process element, in any workflow. */
export function groupStartedProcesses(workflows: WorkflowResponse[]): Map<string, Set<string>> {
  const started = new Map<string, Set<string>>();
  for (const workflow of workflows) {
    const byId = new Map(workflow.elements.map((element) => [element.id, element]));
    for (const connector of workflow.connectors) {
      const origin = byId.get(connector.originId);
      const target = byId.get(connector.destinationId);
      if (origin?.type !== "cronJob" || !origin.refId || target?.type !== "process" || !target.refId) continue;
      started.set(origin.refId, (started.get(origin.refId) ?? new Set()).add(target.refId));
    }
  }
  return started;
}
