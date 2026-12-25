import type { ActorIdentity } from "../types/actor";
import { SIGNED_IN_ACTOR_NAME, WORLD_ACTOR_NAME } from "../types/actor";
import { connectionIdOf, pairAllowed } from "../types/connection";
import type { ElementRef, ElementType } from "../types/element-ref";
import { refKey } from "../types/element-ref";
import { hashId } from "../types/helpers/sha256";
import type { AccessLevel } from "../types/resource";

// The shapes of a spec 12 this migration reads: loose on purpose, a stored spec may hold what an older platform wrote.
type Position = { x: number; y: number };
export type Spec12Element = {
  type: string;
  position?: Position;
  endpointId?: string;
  processId?: string;
  eventId?: string;
  cronJobId?: string;
  databaseId?: string;
  toolId?: string;
  endpointKey?: string;
  serviceId?: string;
  name?: string;
};
export type Spec12Workflow = {
  id?: string;
  projectId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  name: string;
  description?: string;
  elements: Record<string, Spec12Element>;
  connectors: Record<
    string,
    { originId: string; destinationId: string; access?: AccessLevel }
  >;
};
export type Spec12Process = {
  id?: string;
  projectId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  name: string;
  description: string;
  serviceId: string;
};
export type Spec12AccessEntry = {
  endpointId: string;
  actorType: string;
  actorRef: string;
  serviceId?: string;
  allowed: boolean;
};
type PluginEntry = { id: string; configuration?: Record<string, unknown> } & Record<string, unknown>;
export type Spec12 = Record<string, unknown> & {
  services?: Record<string, { id?: string; name: string }>;
  endpoints?: Record<string, { serviceId: string } & Record<string, unknown>>;
  workflows?: Record<string, Spec12Workflow>;
  processes?: Record<string, Spec12Process>;
  accessControlAllowList?: Record<string, Spec12AccessEntry>;
  plugins?: PluginEntry[];
};

type Ref = ElementRef;
type Connection = { id: string; from: Ref; to: Ref; access?: AccessLevel };
type Actor = { id: string; name: string; identity: ActorIdentity };
type Workload = { id: string; name: string; serviceIds: string[] };
type FlowNode = { ref: Ref; position: Position };
type FlowEdge = { connectionId: string; fromNode: string; toNode: string };

/**
 * The plugins whose `groups` option named the services of one app before workloads were part of the model, by the last
 * part of their id: genara/nestjs, a platform pin <namespace>/nestjs and the old io.genara.nestjs alike.
 */
const GROUP_PLUGINS = new Set(["nestjs", "commander"]);
const isGroupPlugin = (id: string): boolean => GROUP_PLUGINS.has(id.split("/").pop()!.replace(/^io\.genara\./, ""));

type Configuration = Record<string, unknown> & { options?: Record<string, unknown> };

/** The groups of a configuration, `{ options: { groups } }` as stored or `{ groups }` flat, and the configuration without them. */
function takeGroups(configuration: Configuration): { groups: unknown; rest: Configuration } | undefined {
  const { options } = configuration;
  if (options && typeof options === "object" && "groups" in options) {
    const { groups, ...kept } = options;
    return { groups, rest: { ...configuration, options: kept } };
  }
  if ("groups" in configuration) {
    const { groups, ...rest } = configuration;
    return { groups, rest };
  }
  return undefined;
}

/** A spec 12 holds workflows, processes or an allow list, and no connections yet. */
export function isSpec12(input: unknown): input is Spec12 {
  if (typeof input !== "object" || input === null) return false;
  if ("connections" in input) return false;
  return "workflows" in input || "processes" in input || "accessControlAllowList" in input;
}

export type MigrationResult = { spec: Record<string, unknown>; log: string[] };

// Ids derived from the project and the name: the same in every run, apart in two projects.
const actorIdOf = (scope: string, name: string): string => `ac_${hashId(`${scope}:actor:${name.trim().toLowerCase()}`)}`;
const workloadIdOf = (scope: string, name: string): string => `wl_${hashId(`${scope}:workload:${name}`)}`;

// A role claim: letter or digit first, then letters, digits, "_", "." and "-" (rolePattern).
const roleOf = (name: string): string => {
  const role = name.trim().replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 100);
  return role || "role";
};

const levelRank = (level: AccessLevel | undefined): number => (level === "read" ? 0 : 1);

/**
 * Migrates a specification 12 to 13 (docs/design/connections.md, "Migration 12 → 13"): processes become functions, the
 * `groups` option of genara/nestjs and genara/commander becomes workloads, actor elements become actors (named ones roles),
 * every arrow a connection (a service end written out to its endpoints and functions), allowed entries of the stored allow
 * list without an arrow connections too, and every workflow a flow. Deterministic and idempotent: a spec 13 comes back as it is.
 */
export function migrateSpec12To13(input: unknown): MigrationResult {
  if (!isSpec12(input)) return { spec: input as Record<string, unknown>, log: [] };
  const log: string[] = [];
  const {
    workflows = {},
    processes = {},
    accessControlAllowList = {},
    ...rest
  } = input;
  const services = rest.services ?? {};
  const endpoints: Record<string, { serviceId: string } & Record<string, unknown>> = {};
  for (const [id, endpoint] of Object.entries(rest.endpoints ?? {})) endpoints[id] = { ...endpoint };
  const serviceName = (id: string): string => services[id]?.name ?? id;

  // 1. Functions: every process, same id, no types.
  const functions: Record<string, Spec12Process> = {};
  for (const [id, process] of Object.entries(processes)) functions[id] = { ...process };

  // 2. Workloads from the groups option; the option leaves the plugin's configuration.
  const workloads: Record<string, Workload> = {};
  const workloadOfService = new Map<string, string>();
  const scope = typeof rest.id === "string" ? rest.id : "";
  const plugins = rest.plugins?.map((entry) => {
    const taken = isGroupPlugin(entry.id) && entry.configuration ? takeGroups(entry.configuration as Configuration) : undefined;
    if (!taken) return entry;
    const { groups, rest: configuration } = taken;
    for (const group of Array.isArray(groups) ? (groups as { name?: unknown; serviceIds?: unknown }[]) : []) {
      if (typeof group?.name !== "string" || !Array.isArray(group.serviceIds)) continue;
      const id = workloadIdOf(scope, group.name);
      const workload = workloads[id] ?? { id, name: group.name, serviceIds: [] };
      for (const serviceId of group.serviceIds as string[]) {
        if (!(serviceId in services)) continue;
        const first = workloadOfService.get(serviceId);
        if (first && first !== group.name) {
          log.push(`Service ${serviceName(serviceId)} is in the groups ${first} and ${group.name}: it stays in ${first}`);
          continue;
        }
        if (!workload.serviceIds.includes(serviceId)) workload.serviceIds.push(serviceId);
        workloadOfService.set(serviceId, group.name);
      }
      if (workload.serviceIds.length > 0) workloads[id] = workload;
    }
    if (Array.isArray(groups) && groups.length > 0) log.push(`The groups of ${entry.id} became workloads`);
    return { ...entry, configuration };
  });

  // 3. Actors. A role entry of the allow list checks a claim, exactly as written: its role actor comes first, so a
  //    named actor of the same name (case ignored) becomes that actor. A named actor (a canvas box, NAMED_ACTOR) is
  //    found by its name, trimmed and case ignored: World is public, Signed in authenticated, every other a role of
  //    its name. A role is never matched to World or Signed in by its name: "world" stays a role.
  const actors: Record<string, Actor> = {};
  const byName = new Map<string, string>();
  const byRole = new Map<string, string>();
  const addActor = (name: string, identity: ActorIdentity): string => {
    const id = actorIdOf(scope, name);
    actors[id] = { id, name, identity };
    byName.set(name.toLowerCase(), id);
    if (identity.kind === "role") byRole.set(identity.role, id);
    return id;
  };
  addActor(WORLD_ACTOR_NAME, { kind: "public" });
  addActor(SIGNED_IN_ACTOR_NAME, { kind: "authenticated" });
  const roleActor = (typed: string): string => {
    const role = roleOf(typed);
    const known = byRole.get(role);
    if (known) return known;
    // A name another actor holds (World, or "Admin" of a role spelled otherwise) is told apart by the word Role.
    let name = typed.trim() || role;
    for (let n = 2; byName.has(name.toLowerCase()); n += 1) name = n === 2 ? `Role ${role}` : `Role ${role} ${n}`;
    return addActor(name, { kind: "role", role });
  };
  const actorFor = (typed: string): string => {
    const name = typed.trim();
    const known = byName.get(name.toLowerCase());
    if (known) return known;
    const role = roleOf(name);
    const sameRole = byRole.get(role);
    if (sameRole) return sameRole;
    log.push(`Actor ${name} became a role actor: callers need the role ${role} in their token`);
    return addActor(name, { kind: "role", role });
  };
  for (const key of Object.keys(accessControlAllowList).sort()) {
    const entry = accessControlAllowList[key]!;
    if (entry.actorType === "ROLE" && entry.allowed && entry.actorRef && entry.endpointId in endpoints) roleActor(entry.actorRef);
  }

  // The receivers and callers a service stands for, sorted by id so the result does not depend on key order.
  const endpointsOf = (serviceId: string): Ref[] =>
    Object.keys(endpoints)
      .filter((id) => endpoints[id]!.serviceId === serviceId)
      .sort()
      .map((id) => ({ type: "endpoint", id }));
  const functionsOf = (serviceId: string): Ref[] =>
    Object.keys(functions)
      .filter((id) => functions[id]!.serviceId === serviceId)
      .sort()
      .map((id) => ({ type: "function", id }));

  /** One workflow element as a ref; a service element as the refs it stands for at this end. */
  const refsOf = (element: Spec12Element, end: "from" | "to", other?: Spec12Element): Ref[] | string => {
    switch (element.type) {
      case "endpoint":
        return element.endpointId && element.endpointId in endpoints ? [{ type: "endpoint", id: element.endpointId }] : "its endpoint does not exist";
      case "process":
        return element.processId && element.processId in functions ? [{ type: "function", id: element.processId }] : "its process does not exist";
      case "event":
        return element.eventId ? [{ type: "event", id: element.eventId }] : "it names no event";
      case "cronJob":
        return element.cronJobId ? [{ type: "cronJob", id: element.cronJobId }] : "it names no cron job";
      case "database":
        return element.databaseId ? [{ type: "database", id: element.databaseId }] : "it names no database";
      case "externalTool":
        return element.toolId
          ? [{ type: "externalTool", id: element.toolId, ...(element.endpointKey ? { endpointKey: element.endpointKey } : {}) }]
          : "it names no tool";
      case "actor":
        return element.name?.trim() ? [{ type: "actor", id: actorFor(element.name) }] : "the actor has no name";
      case "service": {
        if (!element.serviceId || !(element.serviceId in services)) return "its service does not exist";
        // As the origin it is every endpoint and function; as the target of a call every endpoint, of an event every receiver.
        const refs =
          end === "from" || other?.type === "event"
            ? [...endpointsOf(element.serviceId), ...functionsOf(element.serviceId)]
            : endpointsOf(element.serviceId);
        return refs.length > 0 ? refs : `service ${serviceName(element.serviceId)} has no ${end === "from" ? "endpoint or function" : "endpoint"}`;
      }
      default:
        return `the element kind ${element.type} is gone`;
    }
  };

  // 4. Connections, once per pair, at the highest access.
  const connections: Record<string, Connection> = {};
  const explicitReadwrite = new Set<string>();
  const connect = (from: Ref, to: Ref, access?: AccessLevel): string => {
    const id = connectionIdOf(from, to);
    const known = connections[id];
    const level = to.type === "database" ? access : undefined;
    if (level === "readwrite") explicitReadwrite.add(id);
    if (!known) {
      connections[id] = { id, from, to, ...(to.type === "database" ? { access: level } : {}) };
      return id;
    }
    if (to.type === "database" && levelRank(level) > levelRank(known.access)) known.access = level;
    return id;
  };
  const writtenOut = new Map<string, number>();
  const resolved = new Map<string, Map<string, { id: string; from: Ref; to: Ref }[]>>();
  for (const [workflowId, workflow] of Object.entries(workflows)) {
    const byConnector = new Map<string, { id: string; from: Ref; to: Ref }[]>();
    resolved.set(workflowId, byConnector);
    for (const [connectorId, connector] of Object.entries(workflow.connectors ?? {})) {
      const origin = workflow.elements?.[connector.originId];
      const target = workflow.elements?.[connector.destinationId];
      const where = `Workflow ${workflow.name}, arrow ${connectorId}`;
      if (!origin || !target) {
        log.push(`${where} dropped: an end is not on the canvas`);
        continue;
      }
      const froms = refsOf(origin, "from", target);
      const tos = refsOf(target, "to", origin);
      if (typeof froms === "string" || typeof tos === "string") {
        log.push(`${where} dropped: ${typeof froms === "string" ? froms : tos}`);
        continue;
      }
      const made: { id: string; from: Ref; to: Ref }[] = [];
      for (const from of froms)
        for (const to of tos) {
          if (refKey(from) === refKey(to) || !pairAllowed(from.type, to.type)) continue;
          made.push({ id: connect(from, to, connector.access), from, to });
        }
      if (made.length === 0) {
        log.push(`${where} dropped: a ${origin.type} cannot be connected to a ${target.type}`);
        continue;
      }
      for (const element of [origin, target])
        if (element.type === "service" && element.serviceId)
          writtenOut.set(element.serviceId, (writtenOut.get(element.serviceId) ?? 0) + made.length);
      byConnector.set(connectorId, made);
    }
  }
  for (const [serviceId, count] of writtenOut)
    log.push(`Service ${serviceName(serviceId)} written out to its endpoints and functions: ${count} connections`);

  // 5. Allowed entries of the stored allow list whose pair no connection has yet. The deny-all marker goes: every endpoint is closed but for its connections.
  const fromStore: Connection[] = [];
  const denied = new Set<string>();
  const reaches = (serviceId: string, endpointId: string): boolean =>
    Object.values(connections).some(
      (connection) =>
        connection.to.type === "endpoint" &&
        connection.to.id === endpointId &&
        (connection.from.type === "endpoint" || connection.from.type === "function") &&
        (connection.from.type === "endpoint" ? endpoints[connection.from.id]?.serviceId : functions[connection.from.id]?.serviceId) === serviceId,
    );
  for (const entry of Object.values(accessControlAllowList)) {
    const endpoint = endpoints[entry.endpointId];
    if (!endpoint) continue;
    const to: Ref = { type: "endpoint", id: entry.endpointId };
    if (!entry.allowed) {
      if (entry.actorType === "AUTHENTICATED") denied.add(entry.endpointId);
      continue;
    }
    const add = (from: Ref) => {
      const id = connectionIdOf(from, to);
      if (!connections[id]) fromStore.push(connections[id] = { id, from, to });
    };
    if (entry.actorType === "SERVICE") {
      const caller = entry.actorRef || entry.serviceId || "";
      if (!(caller in services) || caller === endpoint.serviceId || reaches(caller, entry.endpointId)) continue;
      for (const from of [...endpointsOf(caller), ...functionsOf(caller)]) add(from);
    } else if (entry.actorType === "NAMED_ACTOR") add({ type: "actor", id: actorFor(entry.actorRef) });
    else if (entry.actorType === "ROLE") add({ type: "actor", id: roleActor(entry.actorRef) });
    else if (entry.actorType === "AUTHENTICATED") add({ type: "actor", id: actorFor(SIGNED_IN_ACTOR_NAME) });
  }
  if (fromStore.length > 0)
    log.push(`${fromStore.length} connections came from the stored allow list, where no arrow drew them; no flow draws them`);

  // Without a caller an endpoint was public unless it was denied; from 13 on it is closed.
  const called = new Set(Object.values(connections).flatMap(({ from, to }) => (to.type === "endpoint" && from.type !== "event" ? [to.id] : [])));
  const closed = Object.entries(endpoints).filter(([id]) => !called.has(id) && !denied.has(id));
  if (closed.length > 0) {
    const names = closed.slice(0, 10).map(([, endpoint]) => `${endpoint.method} ${endpoint.path}`).sort();
    log.push(
      `${closed.length} endpoints without a caller were public and are closed now; a connection from ${WORLD_ACTOR_NAME} opens one: ${names.join(", ")}${closed.length > names.length ? ", …" : ""}`,
    );
  }

  // Canonical access: absent means readwrite, so a level stays only where it is read or was written as readwrite.
  for (const connection of Object.values(connections)) {
    if (connection.to.type !== "database") continue;
    if (connection.access === "read") continue;
    if (explicitReadwrite.has(connection.id)) connection.access = "readwrite";
    else delete connection.access;
  }

  // 6. Flows: every workflow, same id, name and description; a service node becomes a column of nodes.
  const flows: Record<string, Record<string, unknown>> = {};
  for (const [workflowId, workflow] of Object.entries(workflows)) {
    const nodes: Record<string, FlowNode> = {};
    const edges: Record<string, FlowEdge> = {};
    const byConnector = resolved.get(workflowId) ?? new Map();
    // Node keys and edge keys are two namespaces; a new key is the old one with "-<n>", free in its namespace.
    const nodeKeys = new Set(Object.keys(workflow.elements ?? {}));
    const edgeKeys = new Set(Object.keys(workflow.connectors ?? {}));
    const freeKey = (taken: Set<string>, base: string): string => {
      const stem = base.slice(0, 90);
      for (let n = 1; ; n++) {
        const key = `${stem}-${n}`;
        if (!taken.has(key)) {
          taken.add(key);
          return key;
        }
      }
    };
    for (const [key, element] of Object.entries(workflow.elements ?? {})) {
      if (element.type === "service") continue;
      const refs = refsOf(element, "from");
      if (typeof refs === "string") {
        log.push(`Workflow ${workflow.name}, element ${key} dropped: ${refs}`);
        continue;
      }
      nodes[key] = { ref: refs[0]!, position: element.position ?? { x: 0, y: 0 } };
    }
    // The nodes a service element became, one per ref its arrows use, in a column from its position.
    const columns = new Map<string, Map<string, string>>();
    const nodeFor = (elementKey: string, ref: Ref): string => {
      const element = workflow.elements[elementKey]!;
      if (element.type !== "service") return elementKey;
      const column = columns.get(elementKey) ?? new Map<string, string>();
      columns.set(elementKey, column);
      const known = column.get(refKey(ref));
      if (known) return known;
      const key = freeKey(nodeKeys, elementKey);
      const position = element.position ?? { x: 0, y: 0 };
      nodes[key] = { ref, position: { x: position.x, y: position.y + column.size * 90 } };
      column.set(refKey(ref), key);
      return key;
    };
    for (const [connectorId, made] of byConnector) {
      const connector = workflow.connectors[connectorId]!;
      for (const pair of made as { id: string; from: Ref; to: Ref }[]) {
        const key = made.length === 1 ? connectorId : freeKey(edgeKeys, connectorId);
        edges[key] = {
          connectionId: pair.id,
          fromNode: nodeFor(connector.originId, pair.from),
          toNode: nodeFor(connector.destinationId, pair.to),
        };
      }
    }
    const { elements: _elements, connectors: _connectors, ...head } = workflow;
    flows[workflowId] = { ...head, nodes, edges };
  }

  const spec: Record<string, unknown> = {
    ...rest,
    endpoints,
    ...(plugins ? { plugins } : {}),
    functions,
    connections,
    flows,
    actors,
    workloads,
  };
  return { spec, log };
}

export type { ElementType };
