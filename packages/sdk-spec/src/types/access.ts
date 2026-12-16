import type { AccessLevel } from "./resource";

type Element = { type: string } & Record<string, unknown>;
type Connector = {
  originId: string;
  destinationId: string;
  access?: AccessLevel;
};
type WorkflowView = {
  name: string;
  elements: Record<string, Element>;
  connectors: Record<string, Connector>;
};
type SpecView = {
  workflows: Record<string, WorkflowView>;
  endpoints: Record<string, { serviceId: string }>;
  processes: Record<string, { serviceId?: string }>;
  databases?: Record<string, unknown>;
  externalTools?: Record<string, unknown>;
  cronJobs?: Record<
    string,
    { name: string; schedule: string; timezone?: string }
  >;
};

export type ResourceKind = "database";

/** A service's effective access to one database: the highest level over all arrows, with where they are drawn. */
export type ResourceAccess = {
  serviceId: string;
  kind: ResourceKind;
  resourceId: string;
  level: AccessLevel;
  workflowIds: string[];
};

/** One caller allowed on one endpoint because some workflow draws the arrow; the derived form of an access rule. */
export type CallAccess = {
  endpointId: string;
  actorType: "SERVICE" | "NAMED_ACTOR";
  actorRef: string;
  workflowIds: string[];
};

/** One caller allowed on a whole service, not on one endpoint, because some workflow draws the arrow into its `service` element. */
export type WholeCallAccess = {
  serviceId: string;
  actorType: "SERVICE" | "NAMED_ACTOR";
  actorRef: string;
  workflowIds: string[];
};

/** One caller allowed on an external tool, as a whole or on one endpoint its plugin declares (`endpointKey`). */
export type ToolTargetAccess = {
  toolId: string;
  endpointKey?: string;
  actorType: "SERVICE" | "NAMED_ACTOR" | "TOOL";
  actorRef: string;
  workflowIds: string[];
};

/** One external tool allowed to call an endpoint of a service, or a whole service, because some workflow draws the arrow. */
export type ToolCallAccess = {
  toolId: string;
  endpointId?: string;
  serviceId?: string;
  workflowIds: string[];
};

export type EffectiveAccess = {
  resources: ResourceAccess[];
  calls: CallAccess[];
  wholeCalls: WholeCallAccess[];
  toolTargets: ToolTargetAccess[];
  toolCalls: ToolCallAccess[];
};

/** The service an element acts for: a service element itself, the owner of its endpoint or process; actors and events have none. */
function serviceOf(element: Element, spec: SpecView): string | undefined {
  if (element.type === "service")
    return (element.serviceId as string) || undefined;
  if (element.type === "endpoint")
    return spec.endpoints[element.endpointId as string]?.serviceId;
  if (element.type === "process")
    return spec.processes[element.processId as string]?.serviceId;
  return undefined;
}

const stronger = (a: AccessLevel, b: AccessLevel): AccessLevel =>
  a === "readwrite" || b === "readwrite" ? "readwrite" : "read";

/**
 * Access as the workflows draw it: an arrow from a service, or its endpoint or process, into a database grants
 * its level (readwrite when unset), an arrow into another service's endpoint allows that call, an arrow from an
 * actor allows the named actor. Several arrows for one pair count once, at their highest level.
 */
export function effectiveAccess(spec: SpecView): EffectiveAccess {
  const resources = new Map<string, ResourceAccess>();
  const calls = new Map<string, CallAccess>();
  const wholeCalls = new Map<string, WholeCallAccess>();
  const toolTargets = new Map<string, ToolTargetAccess>();
  const toolCalls = new Map<string, ToolCallAccess>();

  for (const [workflowId, workflow] of Object.entries(spec.workflows)) {
    for (const connector of Object.values(workflow.connectors)) {
      const origin = workflow.elements[connector.originId];
      const target = workflow.elements[connector.destinationId];
      if (!origin || !target) continue;

      if (target.type === "database") {
        const serviceId = serviceOf(origin, spec);
        const resourceId = target.databaseId as string;
        if (!serviceId || !resourceId) continue;
        const key = `${serviceId}|${target.type}|${resourceId}`;
        const level = connector.access ?? "readwrite";
        const known = resources.get(key);
        if (known) {
          known.level = stronger(known.level, level);
          if (!known.workflowIds.includes(workflowId))
            known.workflowIds.push(workflowId);
        } else {
          resources.set(key, {
            serviceId,
            kind: target.type,
            resourceId,
            level,
            workflowIds: [workflowId],
          });
        }
        continue;
      }

      if (target.type === "externalTool") {
        const toolId = target.toolId as string;
        const endpointKey =
          typeof target.endpointKey === "string"
            ? target.endpointKey
            : undefined;
        const callerService = serviceOf(origin, spec);
        const caller =
          origin.type === "actor"
            ? {
                actorType: "NAMED_ACTOR" as const,
                actorRef: origin.name as string,
              }
            : origin.type === "externalTool" && origin.toolId !== toolId
              ? {
                  actorType: "TOOL" as const,
                  actorRef: origin.toolId as string,
                }
              : callerService
                ? { actorType: "SERVICE" as const, actorRef: callerService }
                : undefined;
        if (!toolId || !caller) continue;
        const toolKey = `${toolId}|${endpointKey ?? ""}|${caller.actorType}|${caller.actorRef}`;
        const knownTool = toolTargets.get(toolKey);
        if (knownTool) {
          if (!knownTool.workflowIds.includes(workflowId))
            knownTool.workflowIds.push(workflowId);
        } else {
          toolTargets.set(toolKey, {
            toolId,
            ...(endpointKey ? { endpointKey } : {}),
            ...caller,
            workflowIds: [workflowId],
          });
        }
        continue;
      }
      if (
        origin.type === "externalTool" &&
        (target.type === "endpoint" || target.type === "service")
      ) {
        const toolId = origin.toolId as string;
        const endpointId =
          target.type === "endpoint"
            ? (target.endpointId as string)
            : undefined;
        const serviceId =
          target.type === "service" ? (target.serviceId as string) : undefined;
        if (!toolId || !(endpointId ? spec.endpoints[endpointId] : serviceId))
          continue;
        const callKey = `${toolId}|${endpointId ?? ""}|${serviceId ?? ""}`;
        const knownCall = toolCalls.get(callKey);
        if (knownCall) {
          if (!knownCall.workflowIds.includes(workflowId))
            knownCall.workflowIds.push(workflowId);
        } else {
          toolCalls.set(callKey, {
            toolId,
            ...(endpointId ? { endpointId } : {}),
            ...(serviceId ? { serviceId } : {}),
            workflowIds: [workflowId],
          });
        }
        continue;
      }
      if (target.type !== "endpoint" && target.type !== "service") continue;
      const endpointId =
        target.type === "endpoint" ? (target.endpointId as string) : undefined;
      const callee = endpointId
        ? spec.endpoints[endpointId]?.serviceId
        : (target.serviceId as string);
      if (!callee) continue;
      const caller =
        origin.type === "actor"
          ? {
              actorType: "NAMED_ACTOR" as const,
              actorRef: origin.name as string,
            }
          : serviceOf(origin, spec) && serviceOf(origin, spec) !== callee
            ? {
                actorType: "SERVICE" as const,
                actorRef: serviceOf(origin, spec)!,
              }
            : undefined;
      if (!caller) continue;
      if (!endpointId) {
        const wholeKey = `${callee}|${caller.actorType}|${caller.actorRef}`;
        const knownWhole = wholeCalls.get(wholeKey);
        if (knownWhole) {
          if (!knownWhole.workflowIds.includes(workflowId))
            knownWhole.workflowIds.push(workflowId);
        } else {
          wholeCalls.set(wholeKey, {
            serviceId: callee,
            ...caller,
            workflowIds: [workflowId],
          });
        }
        continue;
      }
      const key = `${endpointId}|${caller.actorType}|${caller.actorRef}`;
      const known = calls.get(key);
      if (known) {
        if (!known.workflowIds.includes(workflowId))
          known.workflowIds.push(workflowId);
      } else {
        calls.set(key, { endpointId, ...caller, workflowIds: [workflowId] });
      }
    }
  }

  const byKey = <T>(map: Map<string, T>) =>
    [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value);
  return {
    resources: byKey(resources),
    calls: byKey(calls),
    wholeCalls: byKey(wholeCalls),
    toolTargets: byKey(toolTargets),
    toolCalls: byKey(toolCalls),
  };
}

/** Every message workflowIssues can report, by key. */
export const WORKFLOW_ISSUES = {
  resourceMissing: "Element names a database that does not exist",
  accessOnCall: "Only an arrow into a database carries an access level",
  toolMissing: "Element names an external tool that does not exist",
  cronJobMissing: "Element names a cron job that does not exist",
  cronJobTarget: "A cron job's arrow must point at a process",
} as const;

/** Cross-reference problems of the workflows against the specification, as [path, message] pairs. */
export function workflowIssues(spec: SpecView): [string[], string][] {
  const issues: [string[], string][] = [];
  for (const [workflowId, workflow] of Object.entries(spec.workflows)) {
    for (const [elementId, element] of Object.entries(workflow.elements)) {
      const missing =
        element.type === "database" &&
        !((element.databaseId as string) in (spec.databases ?? {}));
      if (missing)
        issues.push([
          [workflowId, "elements", elementId],
          WORKFLOW_ISSUES.resourceMissing,
        ]);
      if (
        element.type === "externalTool" &&
        !((element.toolId as string) in (spec.externalTools ?? {}))
      ) {
        issues.push([
          [workflowId, "elements", elementId],
          WORKFLOW_ISSUES.toolMissing,
        ]);
      }
      if (
        element.type === "cronJob" &&
        !((element.cronJobId as string) in (spec.cronJobs ?? {}))
      ) {
        issues.push([
          [workflowId, "elements", elementId, "cronJobId"],
          WORKFLOW_ISSUES.cronJobMissing,
        ]);
      }
    }
    for (const [connectorId, connector] of Object.entries(
      workflow.connectors,
    )) {
      const origin = workflow.elements[connector.originId];
      const target = workflow.elements[connector.destinationId];
      if (connector.access && target && target.type !== "database") {
        issues.push([
          [workflowId, "connectors", connectorId, "access"],
          WORKFLOW_ISSUES.accessOnCall,
        ]);
      }
      if (origin?.type === "cronJob" && target && target.type !== "process") {
        issues.push([
          [workflowId, "connectors", connectorId],
          WORKFLOW_ISSUES.cronJobTarget,
        ]);
      }
    }
  }
  return issues;
}

/** One cron job as a runtime plugin deploys it: its name, when it fires, and the processes its arrows reach. */
export type CronJobLayout = {
  id: string;
  name: string;
  schedule: string;
  timezone: string;
  processes: { id: string; name: string; serviceId: string }[];
};

/** Every cron job of the spec, sorted by name, with the processes the workflows draw it into, sorted by name; the one view all cron job plugins share. */
export function cronJobLayout(
  spec: SpecView & {
    processes: Record<string, { name?: string; serviceId?: string }>;
  },
): CronJobLayout[] {
  const reached = new Map<string, Set<string>>();
  for (const workflow of Object.values(spec.workflows)) {
    for (const connector of Object.values(workflow.connectors)) {
      const origin = workflow.elements[connector.originId];
      const target = workflow.elements[connector.destinationId];
      if (origin?.type !== "cronJob" || target?.type !== "process") continue;
      const cronJobId = origin.cronJobId as string;
      const processId = target.processId as string;
      if (
        !(cronJobId in (spec.cronJobs ?? {})) ||
        !(processId in spec.processes)
      )
        continue;
      reached.set(
        cronJobId,
        (reached.get(cronJobId) ?? new Set()).add(processId),
      );
    }
  }
  return Object.entries(spec.cronJobs ?? {})
    .map(([id, cronJob]) => ({
      id,
      name: cronJob.name,
      schedule: cronJob.schedule,
      timezone: cronJob.timezone ?? "UTC",
      processes: [...(reached.get(id) ?? [])]
        .map((processId) => ({
          id: processId,
          name: spec.processes[processId]!.name ?? processId,
          serviceId: spec.processes[processId]!.serviceId ?? "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
