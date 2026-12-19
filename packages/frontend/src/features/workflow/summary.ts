import type { WorkflowPalette, WorkflowResponse } from "@core/schemas/workflow";
import type { WorkflowGraph } from "./doc";

const sortedNames = (names: Set<string>) => [...names].sort((a, b) => a.localeCompare(b));

export function workflowServices(workflow: WorkflowResponse): string[] {
  const names = new Set<string>();
  for (const element of workflow.elements) {
    if ((element.type === "endpoint" || element.type === "process") && element.detail) {
      names.add(element.detail);
    }
  }
  return sortedNames(names);
}

export function graphServices(graph: WorkflowGraph, palette: WorkflowPalette): string[] {
  const detailOf = new Map(
    [...palette.endpoints, ...palette.processes].map((entry) => [entry.id, entry.detail]),
  );
  const names = new Set<string>();
  for (const element of graph.elements) {
    if (element.type !== "endpoint" && element.type !== "process") continue;
    const detail = element.refId ? detailOf.get(element.refId) : undefined;
    if (detail) names.add(detail);
  }
  return sortedNames(names);
}

export function matchesWorkflowSearch(workflow: WorkflowResponse, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    workflow.name.toLowerCase().includes(needle) ||
    workflow.description.toLowerCase().includes(needle) ||
    workflow.elements.some((element) => element.label.toLowerCase().includes(needle))
  );
}
