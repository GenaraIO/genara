import { paletteLookup } from "@/features/graph/palette";
import type { FlowPalette, FlowResponse } from "@core/schemas/flow";
import type { FlowGraph } from "./doc";

const sortedNames = (names: Set<string>) => [...names].sort((a, b) => a.localeCompare(b));

/** The services whose endpoints and functions the flow shows, by name. */
export function flowServices(flow: FlowResponse): string[] {
  const names = new Set<string>();
  for (const node of flow.nodes) {
    if ((node.ref.type === "endpoint" || node.ref.type === "function") && node.ref.detail) names.add(node.ref.detail);
  }
  return sortedNames(names);
}

export function graphServices(graph: FlowGraph, palette: FlowPalette): string[] {
  const lookup = paletteLookup(palette);
  const names = new Set<string>();
  for (const node of graph.nodes) {
    if (node.ref.type !== "endpoint" && node.ref.type !== "function") continue;
    const detail = lookup(node.ref)?.detail;
    if (detail) names.add(detail);
  }
  return sortedNames(names);
}

export function matchesFlowSearch(flow: FlowResponse, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    flow.name.toLowerCase().includes(needle) ||
    flow.description.toLowerCase().includes(needle) ||
    flow.nodes.some((node) => node.ref.label.toLowerCase().includes(needle))
  );
}

/** The flows that show an element, in any node. */
export const flowsShowing = (flows: FlowResponse[], id: string): FlowResponse[] =>
  flows.filter((flow) => flow.nodes.some((node) => node.ref.id === id));
