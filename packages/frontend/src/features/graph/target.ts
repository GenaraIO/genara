import type { ElementTypeName } from "@core/schemas/flow";
import { isBuiltIn } from "./loose";
import type { End, Graph } from "./model";

/** What the pictures of the project show and somebody can change. An endpoint is found by its service. */
export type EditTarget = { type: ElementTypeName | "service" | "workload"; id: string; serviceId?: string };

/** What to edit about an element; the actors every project has cannot be changed. */
export const targetOf = (end: End): EditTarget | undefined => (isBuiltIn(end) ? undefined : { type: end.type, id: end.ref.id, ...(end.serviceId ? { serviceId: end.serviceId } : {}) });

/** What a node of the connections graph stands for: by the id of a workload, service or tool, or the key of an element. */
export function targetOfNode(graph: Graph, nodeId: string): EditTarget | undefined {
  // A service in no workload is one of its own, under its own id.
  if (graph.services.some((service) => service.id === nodeId)) return { type: "service", id: nodeId };
  if (graph.workloads.some((workload) => workload.id === nodeId)) return { type: "workload", id: nodeId };
  if (graph.tools.some((tool) => tool.id === nodeId)) return { type: "externalTool", id: nodeId };
  const end = graph.ends.get(nodeId);
  return end && targetOf(end);
}
