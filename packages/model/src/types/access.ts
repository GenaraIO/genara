import type { AccessLevel } from "./resource";
import type { ActorIdentity } from "./actor";
import type { ElementRef, ElementType } from "./element-ref";
import { connectionIdOf, pairAllowed } from "./connection";
import { workloadOf } from "./workload";

type Ref = Pick<ElementRef, "type" | "id" | "endpointKey">;
type SpecView = {
  connections: Record<string, { from: Ref; to: Ref; access?: AccessLevel }>;
  flows?: Record<
    string,
    {
      nodes: Record<string, { ref: Ref; position?: unknown }>;
      edges: Record<
        string,
        { connectionId: string; fromNode: string; toNode: string }
      >;
    }
  >;
  services?: Record<string, unknown>;
  endpoints: Record<string, { serviceId: string }>;
  functions: Record<
    string,
    { serviceId?: string; inputDataTypeId?: string; outputDataTypeId?: string }
  >;
  events?: Record<string, unknown>;
  actors?: Record<string, { name: string; identity: ActorIdentity }>;
  workloads?: Record<string, { name: string; serviceIds: string[] }>;
  databases?: Record<string, unknown>;
  externalTools?: Record<string, unknown>;
  cronJobs?: Record<
    string,
    { name: string; schedule: string; timezone?: string }
  >;
};

export type ResourceKind = "database";

/** The one actorRef of a PUBLIC or AUTHENTICATED caller: it names no identity and no role. */
export const ANY_CALLER_REF = "*";

/**
 * Who calls, as an allow list names it: a service (by id), anyone (PUBLIC), any valid token (AUTHENTICATED) or a role of
 * the token (ROLE, by role). An actor of the spec becomes one of the last three by its identity.
 */
export type CallerType = "SERVICE" | "PUBLIC" | "AUTHENTICATED" | "ROLE";

/** A service's effective access to one database: the highest level over all connections, with the flows that draw them. */
export type ResourceAccess = {
  serviceId: string;
  kind: ResourceKind;
  resourceId: string;
  level: AccessLevel;
  flowIds: string[];
};

/** One caller allowed on one endpoint because a connection says so; the derived form of an access rule. */
export type CallAccess = {
  endpointId: string;
  actorType: CallerType;
  actorRef: string;
  /** The actor of the spec, when an actor calls. */
  actorId?: string;
  flowIds: string[];
};

/** How a call to a function travels: within one workload it is a call in process, across workloads an RPC. */
export type CallKind = "in-process" | "rpc";

/** One caller of one function, with how the call travels. A cron job's start is in cronJobLayout, not here. */
export type FunctionCallAccess = {
  functionId: string;
  actorType: CallerType | "TOOL";
  actorRef: string;
  actorId?: string;
  kind: CallKind;
  flowIds: string[];
};

/** One caller allowed on an external tool, as a whole or on one endpoint its plugin declares (`endpointKey`). */
export type ToolTargetAccess = {
  toolId: string;
  endpointKey?: string;
  actorType: CallerType | "TOOL";
  actorRef: string;
  actorId?: string;
  flowIds: string[];
};

/** One external tool allowed to call an endpoint or a function. */
export type ToolCallAccess = {
  toolId: string;
  endpointId?: string;
  functionId?: string;
  flowIds: string[];
};

export type EffectiveAccess = {
  resources: ResourceAccess[];
  calls: CallAccess[];
  functionCalls: FunctionCallAccess[];
  toolTargets: ToolTargetAccess[];
  toolCalls: ToolCallAccess[];
};

/** The service an end belongs to: the owner of its endpoint or function. Every other kind has none. */
export function ownerServiceOf(
  ref: Ref,
  spec: Pick<SpecView, "endpoints" | "functions">,
): string | undefined {
  // Hand-built specs in tests may leave a part out; a stored one always has it.
  if (ref.type === "endpoint") return spec.endpoints?.[ref.id]?.serviceId;
  if (ref.type === "function")
    return spec.functions?.[ref.id]?.serviceId || undefined;
  return undefined;
}

/** The flows that draw each connection, by connection id, sorted. */
export function flowIdsByConnection(
  spec: Pick<SpecView, "flows">,
): Map<string, string[]> {
  const byConnection = new Map<string, string[]>();
  for (const [flowId, flow] of Object.entries(spec.flows ?? {})) {
    for (const edge of Object.values(flow.edges)) {
      const known = byConnection.get(edge.connectionId) ?? [];
      if (!known.includes(flowId)) known.push(flowId);
      byConnection.set(edge.connectionId, known);
    }
  }
  for (const ids of byConnection.values()) ids.sort();
  return byConnection;
}

const stronger = (a: AccessLevel, b: AccessLevel): AccessLevel =>
  a === "readwrite" || b === "readwrite" ? "readwrite" : "read";

type Caller = { actorType: CallerType | "TOOL"; actorRef: string; actorId?: string };

/** An actor as a caller, by its identity. */
function actorCaller(spec: SpecView, actorId: string): Caller | undefined {
  const identity = spec.actors?.[actorId]?.identity;
  if (!identity) return undefined;
  if (identity.kind === "public")
    return { actorType: "PUBLIC", actorRef: ANY_CALLER_REF, actorId };
  if (identity.kind === "authenticated")
    return { actorType: "AUTHENTICATED", actorRef: ANY_CALLER_REF, actorId };
  return { actorType: "ROLE", actorRef: identity.role, actorId };
}

function callerOf(spec: SpecView, from: Ref): Caller | undefined {
  if (from.type === "actor") return actorCaller(spec, from.id);
  if (from.type === "externalTool")
    return { actorType: "TOOL", actorRef: from.id };
  const serviceId = ownerServiceOf(from, spec);
  return serviceId ? { actorType: "SERVICE", actorRef: serviceId } : undefined;
}

/**
 * Access as the connections say it: a connection from an endpoint or function into a database grants its service the
 * level (readwrite when unset), one into another service's endpoint allows that service to call it, one from an actor
 * allows callers with its identity. What a service may do is the union of what its endpoints and functions may do.
 */
export function effectiveAccess(spec: SpecView): EffectiveAccess {
  const resources = new Map<string, ResourceAccess>();
  const calls = new Map<string, CallAccess>();
  const functionCalls = new Map<string, FunctionCallAccess>();
  const toolTargets = new Map<string, ToolTargetAccess>();
  const toolCalls = new Map<string, ToolCallAccess>();
  const drawnBy = flowIdsByConnection(spec);
  const addFlows = (into: { flowIds: string[] }, flowIds: string[]) => {
    for (const id of flowIds) if (!into.flowIds.includes(id)) into.flowIds.push(id);
    into.flowIds.sort();
  };

  for (const [connectionId, connection] of Object.entries(spec.connections ?? {})) {
    const { from, to } = connection;
    const flowIds = drawnBy.get(connectionId) ?? [];

    if (to.type === "database") {
      const serviceId = ownerServiceOf(from, spec);
      if (!serviceId || !(to.id in (spec.databases ?? {}))) continue;
      const key = `${serviceId}|database|${to.id}`;
      const level = connection.access ?? "readwrite";
      const known = resources.get(key);
      if (known) {
        known.level = stronger(known.level, level);
        addFlows(known, flowIds);
      } else {
        resources.set(key, {
          serviceId,
          kind: "database",
          resourceId: to.id,
          level,
          flowIds: [...flowIds],
        });
      }
      continue;
    }

    if (to.type === "externalTool") {
      const caller = callerOf(spec, from);
      if (!caller || (caller.actorType === "TOOL" && caller.actorRef === to.id))
        continue;
      if (!(to.id in (spec.externalTools ?? {}))) continue;
      const key = `${to.id}|${to.endpointKey ?? ""}|${caller.actorType}|${caller.actorRef}`;
      const known = toolTargets.get(key);
      if (known) addFlows(known, flowIds);
      else
        toolTargets.set(key, {
          toolId: to.id,
          ...(to.endpointKey ? { endpointKey: to.endpointKey } : {}),
          ...caller,
          flowIds: [...flowIds],
        });
      continue;
    }

    if (to.type !== "endpoint" && to.type !== "function") continue;
    const callee = ownerServiceOf(to, spec);
    if (!callee) continue;

    if (from.type === "externalTool") {
      const key = `${from.id}|${to.type}|${to.id}`;
      const known = toolCalls.get(key);
      if (known) addFlows(known, flowIds);
      else
        toolCalls.set(key, {
          toolId: from.id,
          ...(to.type === "endpoint" ? { endpointId: to.id } : { functionId: to.id }),
          flowIds: [...flowIds],
        });
      continue;
    }

    const caller = callerOf(spec, from);
    if (!caller) continue;

    if (to.type === "function") {
      const kind: CallKind =
        caller.actorType === "SERVICE" &&
        workloadOf(spec, caller.actorRef) === workloadOf(spec, callee)
          ? "in-process"
          : "rpc";
      const key = `${to.id}|${caller.actorType}|${caller.actorRef}`;
      const known = functionCalls.get(key);
      if (known) addFlows(known, flowIds);
      else
        functionCalls.set(key, {
          functionId: to.id,
          ...caller,
          kind,
          flowIds: [...flowIds],
        });
      continue;
    }

    // A call within one service needs no rule.
    if (caller.actorType === "SERVICE" && caller.actorRef === callee) continue;
    if (caller.actorType === "TOOL") continue;
    const key = `${to.id}|${caller.actorType}|${caller.actorRef}`;
    const known = calls.get(key);
    if (known) addFlows(known, flowIds);
    else
      calls.set(key, {
        endpointId: to.id,
        actorType: caller.actorType,
        actorRef: caller.actorRef,
        ...(caller.actorId ? { actorId: caller.actorId } : {}),
        flowIds: [...flowIds],
      });
  }

  const byKey = <T>(map: Map<string, T>) =>
    [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value);
  return {
    resources: byKey(resources),
    calls: byKey(calls),
    functionCalls: byKey(functionCalls),
    toolTargets: byKey(toolTargets),
    toolCalls: byKey(toolCalls),
  };
}

/** Every message connectionIssues can report, by key. */
export const CONNECTION_ISSUES = {
  endMissing: "Connection names an element that does not exist",
  pairNotAllowed: "These two kinds cannot be connected in this direction",
  accessOnCall: "Only a connection into a database carries an access level",
  idNotDerived: "A connection's id is derived from its two ends (connectionIdOf)",
  edgeConnectionMissing: "Edge names a connection that does not exist",
  edgeNodeMissing: "Edge names a node that is not on its flow",
  edgeNodeMismatch: "The nodes of an edge show the connection's two ends, in its direction",
  nodeElementMissing: "Node shows an element that does not exist",
} as const;

const COLLECTION_OF: Record<ElementType, keyof SpecView> = {
  endpoint: "endpoints",
  function: "functions",
  event: "events",
  cronJob: "cronJobs",
  database: "databases",
  externalTool: "externalTools",
  actor: "actors",
};

const exists = (spec: SpecView, ref: Ref): boolean => {
  const collection = spec[COLLECTION_OF[ref.type as ElementType]] as
    | Record<string, unknown>
    | undefined;
  return collection !== undefined && ref.id in collection;
};

const sameEnd = (left: Ref, right: Ref): boolean =>
  left.type === right.type &&
  left.id === right.id &&
  (left.endpointKey ?? "") === (right.endpointKey ?? "");

/** Problems of the connections and the flows against the specification, as [path, message] pairs from the spec's root. */
export function connectionIssues(spec: SpecView): [string[], string][] {
  const issues: [string[], string][] = [];
  for (const [id, connection] of Object.entries(spec.connections)) {
    const path = ["connections", id];
    if (!exists(spec, connection.from))
      issues.push([[...path, "from"], CONNECTION_ISSUES.endMissing]);
    if (!exists(spec, connection.to))
      issues.push([[...path, "to"], CONNECTION_ISSUES.endMissing]);
    if (!pairAllowed(connection.from.type as ElementType, connection.to.type as ElementType))
      issues.push([path, CONNECTION_ISSUES.pairNotAllowed]);
    if (connection.access && connection.to.type !== "database")
      issues.push([[...path, "access"], CONNECTION_ISSUES.accessOnCall]);
    const derived = connectionIdOf(connection.from as ElementRef, connection.to as ElementRef);
    const stated = (connection as { id?: string }).id;
    if (id !== derived || (stated !== undefined && stated !== derived))
      issues.push([path, CONNECTION_ISSUES.idNotDerived]);
  }
  for (const [flowId, flow] of Object.entries(spec.flows ?? {})) {
    for (const [key, node] of Object.entries(flow.nodes)) {
      if (!exists(spec, node.ref))
        issues.push([["flows", flowId, "nodes", key, "ref"], CONNECTION_ISSUES.nodeElementMissing]);
    }
    for (const [key, edge] of Object.entries(flow.edges)) {
      const path = ["flows", flowId, "edges", key];
      const connection = spec.connections[edge.connectionId];
      const fromNode = flow.nodes[edge.fromNode];
      const toNode = flow.nodes[edge.toNode];
      if (!connection)
        issues.push([[...path, "connectionId"], CONNECTION_ISSUES.edgeConnectionMissing]);
      if (!fromNode)
        issues.push([[...path, "fromNode"], CONNECTION_ISSUES.edgeNodeMissing]);
      if (!toNode)
        issues.push([[...path, "toNode"], CONNECTION_ISSUES.edgeNodeMissing]);
      if (
        connection &&
        fromNode &&
        toNode &&
        !(sameEnd(fromNode.ref, connection.from) && sameEnd(toNode.ref, connection.to))
      )
        issues.push([path, CONNECTION_ISSUES.edgeNodeMismatch]);
    }
  }
  return issues;
}

/** What the model allows but a person should see, with the path of the element it is about. */
export type ModelWarning = { path: string[]; message: string };

/**
 * The warnings of the connections: one no flow draws (nothing explains why the access exists), and a function called
 * across workloads that declares neither an input nor an output type (an RPC needs its messages).
 */
export function connectionWarnings(spec: SpecView): ModelWarning[] {
  const warnings: ModelWarning[] = [];
  const drawn = flowIdsByConnection(spec);
  for (const id of Object.keys(spec.connections).sort())
    if (!drawn.has(id))
      warnings.push({
        path: ["connections", id],
        message: "No flow draws this connection: nothing explains why the access exists",
      });
  const rpc = new Set(
    effectiveAccess(spec)
      .functionCalls.filter((call) => call.kind === "rpc")
      .map((call) => call.functionId),
  );
  for (const id of [...rpc].sort()) {
    const fn = spec.functions[id];
    if (fn && !fn.inputDataTypeId && !fn.outputDataTypeId)
      warnings.push({
        path: ["functions", id],
        message: "Called across workloads, but declares neither an input nor an output type: an RPC needs its messages",
      });
  }
  return warnings;
}

/** One cron job as a runtime plugin deploys it: its name, when it fires, and the functions it starts. */
export type CronJobLayout = {
  id: string;
  name: string;
  schedule: string;
  timezone: string;
  functions: { id: string; name: string; serviceId: string }[];
};

/** Every cron job of the spec, sorted by name, with the functions its connections start, sorted by name; the one view all cron job plugins share. */
export function cronJobLayout(
  spec: Pick<SpecView, "connections" | "cronJobs"> & {
    functions: Record<string, { name?: string; serviceId?: string }>;
  },
): CronJobLayout[] {
  const reached = new Map<string, Set<string>>();
  const functions = spec.functions ?? {};
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    if (from.type !== "cronJob" || to.type !== "function") continue;
    if (!(from.id in (spec.cronJobs ?? {})) || !(to.id in functions)) continue;
    reached.set(from.id, (reached.get(from.id) ?? new Set()).add(to.id));
  }
  return Object.entries(spec.cronJobs ?? {})
    .map(([id, cronJob]) => ({
      id,
      name: cronJob.name,
      schedule: cronJob.schedule,
      timezone: cronJob.timezone ?? "UTC",
      functions: [...(reached.get(id) ?? [])]
        .map((functionId) => ({
          id: functionId,
          name: functions[functionId]!.name ?? functionId,
          serviceId: functions[functionId]!.serviceId ?? "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
