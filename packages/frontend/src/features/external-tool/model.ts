import type { ExternalToolResponse, ToolAccessEntry } from "@core/schemas/external-tool";
import type { WorkflowResponse } from "@core/schemas/workflow";

export type ToolCaller = {
  key: string;
  actorType: ToolAccessEntry["actorType"];
  actorRef: string;
  name: string;
  endpointKeys: (string | null)[];
  steps: { workflowId: string; workflowName: string; step: string | null }[];
};

const ACTOR_ORDER: Record<ToolAccessEntry["actorType"], number> = { SERVICE: 0, TOOL: 1, NAMED_ACTOR: 2 };

function resolveName(entry: ToolAccessEntry, services: { id: string; name: string }[], tools: { id: string; name: string }[]): string {
  if (entry.actorType === "SERVICE") return services.find((service) => service.id === entry.actorRef)?.name ?? entry.actorRef;
  if (entry.actorType === "TOOL") return tools.find((tool) => tool.id === entry.actorRef)?.name ?? entry.actorRef;
  return entry.actorRef;
}

/** Every caller of a tool with the workflows that allow it, services first; a plugin endpoint shows as the step. */
export function groupToolCallers(
  access: ToolAccessEntry[],
  services: { id: string; name: string }[],
  tools: { id: string; name: string }[],
): ToolCaller[] {
  const callers = new Map<string, ToolCaller>();
  for (const entry of access) {
    const key = `${entry.actorType}:${entry.actorRef}`;
    const caller = callers.get(key) ?? { key, actorType: entry.actorType, actorRef: entry.actorRef, name: resolveName(entry, services, tools), endpointKeys: [], steps: [] };
    const endpointKey = entry.endpointKey ?? null;
    if (!caller.endpointKeys.includes(endpointKey)) caller.endpointKeys.push(endpointKey);
    for (const workflow of entry.workflows) {
      const step = endpointKey;
      const known = caller.steps.some((each) => each.workflowId === workflow.id && each.step === step);
      if (!known) caller.steps.push({ workflowId: workflow.id, workflowName: workflow.name, step });
    }
    callers.set(key, caller);
  }
  return [...callers.values()].sort((a, b) => ACTOR_ORDER[a.actorType] - ACTOR_ORDER[b.actorType] || a.name.localeCompare(b.name));
}

/** The workflows that draw this tool, with or without an arrow that grants access. */
export function findToolWorkflows(tool: Pick<ExternalToolResponse, "id">, workflows: WorkflowResponse[]): WorkflowResponse[] {
  return workflows.filter((workflow) => workflow.elements.some((element) => element.type === "externalTool" && element.refId === tool.id));
}

/** Services that may still be granted for this endpoint key (null is the tool as a whole). */
export function listGrantableServices(
  services: { id: string; name: string }[],
  callers: ToolCaller[],
  endpointKey: string | null = null,
): { id: string; name: string }[] {
  const granted = new Set(callers.filter((caller) => caller.actorType === "SERVICE" && caller.endpointKeys.includes(endpointKey)).map((caller) => caller.actorRef));
  return services.filter((service) => !granted.has(service.id));
}
