import * as Y from "yjs";
import type { ZodType } from "zod";
import { connectionIdOf, refKey, type ElementRef as ModelRef } from "@genara-io/model";
import {
  bulkConnectionSchema,
  createActorSchema,
  createConnectionSchema,
  setManyConnectionsSchema,
  createWorkloadSchema,
  updateActorSchema,
  updateWorkloadSchema,
  type ActorResponse,
  type ConnectionResponse,
  type WorkloadResponse,
} from "@core/schemas/connection";
import { createFlowSchema, flowCanvasSchema, updateFlowSchema, type ElementRefRequest, type FlowPalette, type FlowResponse, type RefView } from "@core/schemas/flow";
import { createFunctionSchema, updateFunctionSchema, type FunctionResponse } from "@core/schemas/function";
import type { ExternalToolResponse } from "@core/schemas/external-tool";
import type { ResourceResponse } from "@core/schemas/resource";
// Not the barrels: they re-export the canvas and dialogs, which a server route must not load.
import { orientPair } from "@/features/connection/pairs";
import { EDGES_KEY, NODES_KEY } from "@/features/flow/doc";
import { findProject, nextId, now, state, type MockConnection, type MockFlow } from "./store";
import type { MockRequest, MockResponse } from "./handle";

/** What the graph reads from lists handle.ts keeps itself. */
export type GraphSources = { databases: ResourceResponse[]; tools: ExternalToolResponse[] };

type Ref = ElementRefRequest;
type ReferenceGroup = { type: string; label: string; items: { id: string; label: string }[] };

const ok = (body: unknown = { success: true }): MockResponse => ({ status: 200, body });
const created = (body: unknown): MockResponse => ({ status: 201, body });
const fail = (status: number, code: string, params?: Record<string, unknown>): MockResponse => ({
  status,
  body: { statusCode: status, code, ...(params ? { params } : {}) },
});
const notHandled = (): MockResponse => fail(404, "ERR_MOCK_ROUTE_UNKNOWN");

const rejected = (schema: ZodType, body: unknown): MockResponse | null => {
  const result = schema.safeParse(body);
  if (result.success) return null;
  return {
    status: 400,
    body: {
      statusCode: 400,
      code: "ERR_VALIDATION",
      details: result.error.issues.filter((issue) => issue.path.length > 0).map((issue) => ({ field: issue.path.join("."), code: issue.message })),
    },
  };
};

// A stand-in for the backend's sha256 plan hash: it changes when the listed references change.
function planHash(references: ReferenceGroup[]): string {
  const text = references.flatMap((group) => group.items.map((item) => `${group.type}:${item.id}`)).sort().join("\n");
  let hash = 5381;
  for (const character of text) hash = (hash * 33) ^ character.charCodeAt(0);
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8);
}

function canDelete(groups: ReferenceGroup[]) {
  const references = groups.filter((group) => group.items.length > 0);
  return { canDelete: references.length === 0, planHash: planHash(references), references };
}

/** Null when the delete may go on: nothing blocks it, or a cascade carries the plan of the check. */
function refuse(query: URLSearchParams, check: ReturnType<typeof canDelete>, code: string): MockResponse | null {
  if (check.canDelete) return null;
  if (query.get("cascade") === "true") return query.get("plan") === check.planHash ? null : fail(409, "ERR_DELETE_PLAN_STALE");
  return fail(409, code, { references: check.references, planHash: check.planHash });
}

// World and Signed in come with every project, as the server seeds them.
function actorsOf(slug: string): ActorResponse[] {
  return (state.actors[slug] ??= [
    { id: `${slug}-ac-world`, name: "World", description: "Anyone, signed in or not", identity: { kind: "public" }, builtIn: true, createdAt: now(), updatedAt: now() },
    { id: `${slug}-ac-signed-in`, name: "Signed in", description: "Anyone who is signed in", identity: { kind: "authenticated" }, builtIn: true, createdAt: now(), updatedAt: now() },
  ]);
}

const servicesOf = (slug: string) => state.services[slug] ?? [];
const endpointsOf = (slug: string) => servicesOf(slug).flatMap((service) => state.endpoints[service.id] ?? []);
const functionsOf = (slug: string) => (state.functions[slug] ??= []);
const connectionsOf = (slug: string) => (state.connections[slug] ??= []);
const flowsOf = (slug: string) => (state.flows[slug] ??= []);

/** Each element of the project as a ref shows it, keyed by refKey without the endpoint key. */
function labelsOf(slug: string, sources: GraphSources): Map<string, Omit<RefView, "type" | "id" | "endpointKey">> {
  const serviceName = new Map(servicesOf(slug).map((service) => [service.id, service.name]));
  const labels = new Map<string, Omit<RefView, "type" | "id" | "endpointKey">>();
  for (const endpoint of endpointsOf(slug))
    labels.set(`endpoint:${endpoint.id}`, { label: `${endpoint.method} ${endpoint.path}`, detail: serviceName.get(endpoint.serviceId), serviceId: endpoint.serviceId });
  for (const fn of functionsOf(slug)) labels.set(`function:${fn.id}`, { label: fn.name, detail: serviceName.get(fn.serviceId), serviceId: fn.serviceId });
  for (const event of state.events[slug] ?? []) labels.set(`event:${event.id}`, { label: event.name });
  for (const job of state.cronJobs[slug] ?? []) labels.set(`cronJob:${job.id}`, { label: job.name, detail: `${job.schedule} · ${job.timezone}` });
  for (const database of sources.databases) labels.set(`database:${database.id}`, { label: database.name });
  for (const tool of sources.tools) labels.set(`externalTool:${tool.id}`, { label: tool.name });
  for (const actor of actorsOf(slug)) labels.set(`actor:${actor.id}`, { label: actor.name, detail: actor.description ?? undefined });
  return labels;
}

function viewRef(ref: Ref, labels: ReturnType<typeof labelsOf>): RefView {
  const known = labels.get(`${ref.type}:${ref.id}`);
  const base = { type: ref.type, id: ref.id, ...(ref.endpointKey ? { endpointKey: ref.endpointKey } : {}) };
  if (!known) return { ...base, label: ref.id, missing: true };
  const detail = ref.endpointKey ? [known.detail, ref.endpointKey].filter(Boolean).join(" · ") : known.detail;
  return { ...base, ...known, ...(detail ? { detail } : {}) };
}

const flowsDrawing = (slug: string, connectionId: string) =>
  flowsOf(slug)
    .filter((flow) => flow.edges.some((edge) => edge.connectionId === connectionId))
    .map((flow) => ({ id: flow.id, name: flow.name }));

function viewConnection(slug: string, connection: MockConnection, labels: ReturnType<typeof labelsOf>): ConnectionResponse {
  return {
    id: connection.id,
    from: viewRef(connection.from, labels),
    to: viewRef(connection.to, labels),
    ...(connection.access ? { access: connection.access } : {}),
    flows: flowsDrawing(slug, connection.id),
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}

const LEVEL = { read: 0, readwrite: 1 } as const;

/** Creates the connection or finds it; access is only ever raised. */
function upsertConnection(slug: string, from: Ref, to: Ref, access?: "read" | "readwrite"): { connection: MockConnection; created: boolean } {
  const id = connectionIdOf(from as ModelRef, to as ModelRef);
  const list = connectionsOf(slug);
  const found = list.find((entry) => entry.id === id);
  const level = to.type === "database" ? (access ?? "read") : undefined;
  if (found) {
    if (level && (!found.access || LEVEL[level] > LEVEL[found.access])) {
      found.access = level;
      found.updatedAt = now();
    }
    return { connection: found, created: false };
  }
  const connection: MockConnection = { id, from, to, ...(level ? { access: level } : {}), createdAt: now(), updatedAt: now() };
  list.push(connection);
  return { connection, created: true };
}

function removeConnections(slug: string, ids: Set<string>) {
  state.connections[slug] = connectionsOf(slug).filter((connection) => !ids.has(connection.id));
  for (const flow of flowsOf(slug)) flow.edges = flow.edges.filter((edge) => !ids.has(edge.connectionId));
}

/** Drops every connection and flow box of an element that is gone, as the server's delete cascades do. */
export function forgetElement(slug: string, id: string) {
  const gone = new Set(connectionsOf(slug).filter((connection) => connection.from.id === id || connection.to.id === id).map((connection) => connection.id));
  removeConnections(slug, gone);
  for (const flow of flowsOf(slug)) {
    const keys = new Set(flow.nodes.filter((node) => node.ref.id === id).map((node) => node.key));
    flow.nodes = flow.nodes.filter((node) => !keys.has(node.key));
    flow.edges = flow.edges.filter((edge) => !keys.has(edge.fromNode) && !keys.has(edge.toNode));
  }
}

const receiversOf = (slug: string, serviceId: string): Ref[] => [
  ...endpointsOf(slug).filter((endpoint) => endpoint.serviceId === serviceId).map((endpoint): Ref => ({ type: "endpoint", id: endpoint.id })),
  ...functionsOf(slug).filter((fn) => fn.serviceId === serviceId).map((fn): Ref => ({ type: "function", id: fn.id })),
];

function connectionsCanDelete(slug: string, ids: string[]) {
  const wanted = new Set(ids);
  const drawing = flowsOf(slug).filter((flow) => flow.edges.some((edge) => wanted.has(edge.connectionId)));
  return canDelete([{ type: "flow", label: "Flows", items: drawing.map((flow) => ({ id: flow.id, label: flow.name })) }]);
}

function serviceDependencies(slug: string, labels: ReturnType<typeof labelsOf>) {
  const byPair = new Map<string, { fromServiceId: string; toServiceId: string; connections: number; flows: Map<string, string> }>();
  for (const connection of connectionsOf(slug)) {
    const from = viewRef(connection.from, labels).serviceId;
    const to = viewRef(connection.to, labels).serviceId;
    if (!from || !to || from === to) continue;
    const key = `${from}>${to}`;
    const entry = byPair.get(key) ?? { fromServiceId: from, toServiceId: to, connections: 0, flows: new Map() };
    entry.connections += 1;
    for (const flow of flowsDrawing(slug, connection.id)) entry.flows.set(flow.id, flow.name);
    byPair.set(key, entry);
  }
  return [...byPair.values()].map(({ flows, ...entry }) => ({ ...entry, flows: [...flows].map(([id, name]) => ({ id, name })) }));
}

function handleConnections({ method, body, query }: MockRequest, slug: string, rest: string[], sources: GraphSources): MockResponse {
  const labels = labelsOf(slug, sources);
  const [id, nested] = rest;
  if (!id && method === "GET") {
    const of = query.get("of");
    const flow = query.get("flow");
    const unflowed = query.get("unflowed") === "true";
    const views = connectionsOf(slug)
      .filter((connection) => !of || connection.from.id === of || connection.to.id === of)
      .map((connection) => viewConnection(slug, connection, labels))
      .filter((view) => (!flow || view.flows.some((each) => each.id === flow)) && (!unflowed || view.flows.length === 0));
    return ok(views);
  }
  if (!id && method === "POST") {
    const invalid = rejected(createConnectionSchema, body);
    if (invalid) return invalid;
    const input = createConnectionSchema.parse(body);
    if (!labels.has(`${input.from.type}:${input.from.id}`) || !labels.has(`${input.to.type}:${input.to.id}`)) return fail(404, "ERR_CONNECTION_END_NOT_FOUND");
    const pair = orientPair(input.from, input.to);
    if (!pair) return fail(422, "ERR_CONNECTION_PAIR_NOT_ALLOWED", { from: input.from.type, to: input.to.type });
    if (input.access && pair.to.type !== "database") return fail(422, "ERR_CONNECTION_ACCESS_ONLY_DATABASE");
    const result = upsertConnection(slug, pair.from, pair.to, input.access);
    if (input.flowId) drawOnFlow(slug, input.flowId, result.connection);
    const view = viewConnection(slug, result.connection, labels);
    return result.created ? created({ connection: view, created: true }) : ok({ connection: view, created: false });
  }
  if (id === "grant-all" && method === "POST") {
    const invalid = rejected(bulkConnectionSchema, body);
    if (invalid) return invalid;
    const input = bulkConnectionSchema.parse(body);
    const receivers = receiversOf(slug, input.serviceId);
    if (receivers.length === 0) return fail(422, "ERR_SERVICE_HAS_NO_RECEIVER");
    const results = receivers.flatMap((to) => (orientPair(input.from, to) ? [upsertConnection(slug, input.from, to)] : []));
    if (input.flowId) for (const { connection } of results) drawOnFlow(slug, input.flowId, connection);
    const made = results.filter((entry) => entry.created).length;
    return ok({ created: made, existing: results.length - made, removed: 0, connections: results.map((entry) => viewConnection(slug, entry.connection, labels)) });
  }
  if (id === "revoke-all" && method === "POST") {
    const invalid = rejected(bulkConnectionSchema.pick({ from: true, serviceId: true }).strict(), body);
    if (invalid) return invalid;
    const { from, serviceId } = bulkConnectionSchema.pick({ from: true, serviceId: true }).parse(body);
    const receivers = new Set(receiversOf(slug, serviceId).map((ref) => `${ref.type}:${ref.id}`));
    const rows = connectionsOf(slug).filter((connection) => connection.from.type === from.type && connection.from.id === from.id && receivers.has(`${connection.to.type}:${connection.to.id}`));
    const refused = refuse(query, connectionsCanDelete(slug, rows.map((row) => row.id)), "ERR_CONNECTION_IN_FLOWS");
    if (refused) return refused;
    const views = rows.map((row) => viewConnection(slug, row, labels));
    removeConnections(slug, new Set(rows.map((row) => row.id)));
    return ok({ created: 0, existing: 0, removed: rows.length, connections: views });
  }
  if (id === "set-many" && method === "POST") {
    const invalid = rejected(setManyConnectionsSchema, body);
    if (invalid) return invalid;
    const input = setManyConnectionsSchema.parse(body);
    const pairs: { from: Ref; to: Ref; access?: "read" | "readwrite" }[] = [];
    for (const { from, to, access } of input.set) {
      const pair = orientPair(from, to);
      if (!pair) return fail(422, "ERR_CONNECTION_PAIR_NOT_ALLOWED", { from: from.type, to: to.type });
      pairs.push({ ...pair, access });
    }
    const existing = new Set(connectionsOf(slug).map((connection) => connection.id));
    const removing = input.remove.filter((entry) => existing.has(entry));
    const refused = refuse(query, connectionsCanDelete(slug, removing), "ERR_CONNECTION_IN_FLOWS");
    if (refused) return refused;
    removeConnections(slug, new Set(removing));
    const result = { created: 0, changed: 0, removed: removing.length };
    for (const { from, to, access } of pairs) {
      const level = to.type === "database" ? (access ?? "readwrite") : undefined;
      const { connection, created: isNew } = upsertConnection(slug, from, to, level);
      if (isNew) result.created += 1;
      else if (level && connection.access !== level) {
        connection.access = level;
        connection.updatedAt = now();
        result.changed += 1;
      }
    }
    return ok(result);
  }
  if (id === "service-dependencies" && method === "GET") return ok(serviceDependencies(slug, labels));

  const connection = connectionsOf(slug).find((entry) => entry.id === id);
  if (!connection) return fail(404, "ERR_CONNECTION_NOT_FOUND");
  if (nested === "can-delete" && method === "GET") return ok(connectionsCanDelete(slug, [connection.id]));
  if (nested) return notHandled();
  if (method === "GET") return ok(viewConnection(slug, connection, labels));
  if (method === "DELETE") {
    const refused = refuse(query, connectionsCanDelete(slug, [connection.id]), "ERR_CONNECTION_IN_FLOWS");
    if (refused) return refused;
    removeConnections(slug, new Set([connection.id]));
    return ok();
  }
  return notHandled();
}

// --- functions ---

function handleFunctions({ method, body, query }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = functionsOf(slug);
  const [id, nested] = rest;
  if (!id && method === "GET") {
    const serviceId = query.get("serviceId");
    return ok(serviceId ? list.filter((fn) => fn.serviceId === serviceId) : list);
  }
  if (!id && method === "POST") {
    const invalid = rejected(createFunctionSchema, body);
    if (invalid) return invalid;
    const input = createFunctionSchema.parse(body);
    if (!servicesOf(slug).some((service) => service.id === input.serviceId)) return fail(404, "ERR_SERVICE_NOT_FOUND");
    if (list.some((fn) => fn.serviceId === input.serviceId && fn.name === input.name)) return fail(409, "ERR_FUNCTION_NAME_EXISTS");
    const fn: FunctionResponse = {
      id: nextId("fn"),
      projectId: findProject(slug)?.id ?? slug,
      serviceId: input.serviceId,
      name: input.name,
      description: input.description ?? "",
      inputDataTypeId: input.inputDataTypeId ?? null,
      outputDataTypeId: input.outputDataTypeId ?? null,
      createdAt: now(),
      updatedAt: now(),
    };
    list.push(fn);
    return created(fn);
  }
  const index = list.findIndex((fn) => fn.id === id);
  if (index < 0) return fail(404, "ERR_FUNCTION_NOT_FOUND");
  const usage = () => elementUsage(slug, id!);
  if (nested === "can-delete" && method === "GET") return ok(usage());
  if (nested) return notHandled();
  if (method === "GET") return ok(list[index]);
  if (method === "PATCH") {
    const invalid = rejected(updateFunctionSchema, body);
    if (invalid) return invalid;
    list[index] = { ...list[index]!, ...updateFunctionSchema.parse(body), updatedAt: now() } as FunctionResponse;
    return ok(list[index]);
  }
  if (method === "DELETE") {
    const refused = refuse(query, usage(), "ERR_FUNCTION_IN_USE");
    if (refused) return refused;
    list.splice(index, 1);
    forgetElement(slug, id!);
    return ok();
  }
  return notHandled();
}

/** The connections and flows that hold an element, as a delete check lists them. */
function elementUsage(slug: string, id: string) {
  const held = connectionsOf(slug).filter((connection) => connection.from.id === id || connection.to.id === id);
  const flows = flowsOf(slug).filter((flow) => flow.nodes.some((node) => node.ref.id === id));
  return canDelete([
    { type: "connection", label: "Connections", items: held.map((connection) => ({ id: connection.id, label: connection.id })) },
    { type: "flow", label: "Flows", items: flows.map((flow) => ({ id: flow.id, label: flow.name })) },
  ]);
}

// --- actors ---

function handleActors({ method, body, query }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = actorsOf(slug);
  const [id, nested] = rest;
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const invalid = rejected(createActorSchema, body);
    if (invalid) return invalid;
    const input = createActorSchema.parse(body);
    if (list.some((actor) => actor.name === input.name)) return fail(409, "ERR_ACTOR_NAME_EXISTS");
    const actor: ActorResponse = {
      id: nextId("ac"),
      name: input.name,
      description: input.description ?? null,
      identity: { kind: "role", role: input.role ?? input.name },
      builtIn: false,
      createdAt: now(),
      updatedAt: now(),
    };
    list.push(actor);
    return created(actor);
  }
  const index = list.findIndex((actor) => actor.id === id);
  if (index < 0) return fail(404, "ERR_ACTOR_NOT_FOUND");
  const actor = list[index]!;
  if (nested === "can-delete" && method === "GET") return ok(elementUsage(slug, actor.id));
  if (nested) return notHandled();
  if (method === "GET") return ok(actor);
  if (actor.builtIn && (method === "PATCH" || method === "DELETE")) return fail(422, "ERR_ACTOR_BUILT_IN");
  if (method === "PATCH") {
    const invalid = rejected(updateActorSchema, body);
    if (invalid) return invalid;
    const input = updateActorSchema.parse(body);
    if (input.name && list.some((other) => other.id !== actor.id && other.name === input.name)) return fail(409, "ERR_ACTOR_NAME_EXISTS");
    list[index] = {
      ...actor,
      ...(input.name ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.role ? { identity: { kind: "role", role: input.role } } : {}),
      updatedAt: now(),
    };
    return ok(list[index]);
  }
  if (method === "DELETE") {
    const refused = refuse(query, elementUsage(slug, actor.id), "ERR_ACTOR_IN_USE");
    if (refused) return refused;
    list.splice(index, 1);
    forgetElement(slug, actor.id);
    return ok();
  }
  return notHandled();
}

// --- workloads ---

function handleWorkloads({ method, body }: MockRequest, slug: string, rest: string[]): MockResponse {
  const list = (state.workloads[slug] ??= []);
  const [id] = rest;
  // A service runs in at most one workload.
  const taken = (serviceIds: string[], except?: string) =>
    list.some((workload) => workload.id !== except && workload.serviceIds.some((serviceId) => serviceIds.includes(serviceId)));
  if (!id && method === "GET") return ok(list);
  if (!id && method === "POST") {
    const invalid = rejected(createWorkloadSchema, body);
    if (invalid) return invalid;
    const input = createWorkloadSchema.parse(body);
    if (list.some((workload) => workload.name === input.name)) return fail(409, "ERR_WORKLOAD_NAME_EXISTS");
    if (taken(input.serviceIds)) return fail(409, "ERR_WORKLOAD_SERVICE_TAKEN");
    const workload: WorkloadResponse = { id: nextId("wl"), name: input.name, description: input.description ?? null, serviceIds: input.serviceIds, createdAt: now(), updatedAt: now() };
    list.push(workload);
    return created(workload);
  }
  const index = list.findIndex((workload) => workload.id === id);
  if (index < 0) return fail(404, "ERR_WORKLOAD_NOT_FOUND");
  if (method === "GET") return ok(list[index]);
  if (method === "PATCH") {
    const invalid = rejected(updateWorkloadSchema, body);
    if (invalid) return invalid;
    const input = updateWorkloadSchema.parse(body);
    if (input.serviceIds && taken(input.serviceIds, id)) return fail(409, "ERR_WORKLOAD_SERVICE_TAKEN");
    const current = list[index]!;
    list[index] = {
      ...current,
      ...(input.name ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.serviceIds ? { serviceIds: input.serviceIds } : {}),
      updatedAt: now(),
    };
    return ok(list[index]);
  }
  if (method === "DELETE") {
    list.splice(index, 1);
    return ok();
  }
  return notHandled();
}

// --- flows ---

function drawOnFlow(slug: string, flowId: string, connection: MockConnection) {
  const flow = flowsOf(slug).find((entry) => entry.id === flowId);
  if (!flow || flow.edges.some((edge) => edge.connectionId === connection.id)) return;
  const nodeFor = (ref: Ref, x: number) => {
    const found = flow.nodes.find((node) => refKey(node.ref as ModelRef) === refKey(ref as ModelRef));
    if (found) return found.key;
    const key = nextId("node");
    flow.nodes.push({ key, ref, position: { x, y: 80 + flow.nodes.length * 60 } });
    return key;
  };
  flow.edges.push({ key: nextId("edge"), connectionId: connection.id, fromNode: nodeFor(connection.from, 80), toNode: nodeFor(connection.to, 380) });
  flow.version += 1;
  flow.updatedAt = now();
}

function viewFlow(slug: string, flow: MockFlow, labels: ReturnType<typeof labelsOf>): FlowResponse {
  const access = new Map(connectionsOf(slug).map((connection) => [connection.id, connection.access]));
  return {
    id: flow.id,
    name: flow.name,
    description: flow.description,
    nodes: flow.nodes.map((node) => ({ key: node.key, ref: viewRef(node.ref, labels), position: node.position })),
    edges: flow.edges.map((edge) => {
      const level = access.get(edge.connectionId);
      return { ...edge, ...(level ? { access: level } : {}) };
    }),
    version: flow.version,
    createdAt: flow.createdAt,
    updatedAt: flow.updatedAt,
  };
}

// The canvas state as the server builds it: a fresh document with the nodes and edges maps.
function canvasState(flow: MockFlow): string {
  const doc = new Y.Doc();
  doc.clientID = 1;
  const nodes = doc.getMap<Y.Map<unknown>>(NODES_KEY);
  for (const node of flow.nodes) {
    const map = new Y.Map<unknown>();
    nodes.set(node.key, map);
    map.set("ref", node.ref);
    map.set("position", node.position);
  }
  const edges = doc.getMap<Y.Map<unknown>>(EDGES_KEY);
  for (const edge of flow.edges) {
    const map = new Y.Map<unknown>();
    edges.set(edge.key, map);
    map.set("connectionId", edge.connectionId);
    map.set("fromNode", edge.fromNode);
    map.set("toNode", edge.toNode);
  }
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  let binary = "";
  for (const byte of update) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function palette(slug: string, sources: GraphSources): FlowPalette {
  const serviceName = new Map(servicesOf(slug).map((service) => [service.id, service.name]));
  return {
    endpoints: endpointsOf(slug).map((endpoint) => ({ id: endpoint.id, label: `${endpoint.method} ${endpoint.path}`, detail: serviceName.get(endpoint.serviceId), serviceId: endpoint.serviceId })),
    functions: functionsOf(slug).map((fn) => ({ id: fn.id, label: fn.name, detail: serviceName.get(fn.serviceId), serviceId: fn.serviceId })),
    events: (state.events[slug] ?? []).map((event) => ({ id: event.id, label: event.name })),
    cronJobs: (state.cronJobs[slug] ?? []).map((job) => ({ id: job.id, label: job.name, detail: `${job.schedule} · ${job.timezone}` })),
    databases: sources.databases.map((database) => ({ id: database.id, label: database.name })),
    tools: sources.tools.map((tool) => ({ id: tool.id, label: tool.name })),
    actors: actorsOf(slug).map((actor) => ({ id: actor.id, label: actor.name, ...(actor.description ? { detail: actor.description } : {}) })),
    services: servicesOf(slug).map((service) => ({ id: service.id, name: service.name })),
  };
}

/** A saved canvas: every edge's connection is the one between its nodes' refs, created when it is missing. */
function saveCanvas(slug: string, flow: MockFlow, body: Record<string, unknown>): MockResponse {
  const invalid = rejected(flowCanvasSchema, body);
  if (invalid) return invalid;
  const canvas = flowCanvasSchema.parse(body);
  if (canvas.version !== undefined && canvas.version !== flow.version) return fail(409, "ERR_FLOW_VERSION_CONFLICT");
  const nodes = Object.entries(canvas.nodes).map(([key, node], index) => ({ key, ref: node.ref, position: node.position ?? { x: 80 + index * 40, y: 80 + index * 40 } }));
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  let createdConnections = 0;
  const edges: MockFlow["edges"] = [];
  for (const [key, edge] of Object.entries(canvas.edges)) {
    const from = byKey.get(edge.fromNode);
    const to = byKey.get(edge.toNode);
    if (!from || !to) return fail(400, "ERR_FLOW_STATE_INVALID");
    const pair = orientPair(from.ref, to.ref);
    if (!pair) return fail(422, "ERR_CONNECTION_PAIR_NOT_ALLOWED", { from: from.ref.type, to: to.ref.type });
    const result = upsertConnection(slug, pair.from, pair.to);
    if (result.created) createdConnections += 1;
    const turned = pair.from !== from.ref;
    edges.push({ key, connectionId: result.connection.id, fromNode: turned ? edge.toNode : edge.fromNode, toNode: turned ? edge.fromNode : edge.toNode });
  }
  flow.nodes = nodes;
  flow.edges = edges;
  flow.version += 1;
  flow.updatedAt = now();
  return ok({ success: true, version: flow.version, createdConnections });
}

// Columns by the longest path from a node without incoming edges, rows in order: a plain stand-in for the server's layout.
function layout(flow: MockFlow) {
  const depth = new Map(flow.nodes.map((node) => [node.key, 0]));
  for (let round = 0; round < flow.nodes.length; round++) {
    for (const edge of flow.edges) depth.set(edge.toNode, Math.max(depth.get(edge.toNode) ?? 0, (depth.get(edge.fromNode) ?? 0) + 1));
  }
  const rows = new Map<number, number>();
  flow.nodes = flow.nodes.map((node) => {
    const column = Math.min(depth.get(node.key) ?? 0, flow.nodes.length);
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    return { ...node, position: { x: 80 + column * 300, y: 80 + row * 130 } };
  });
  flow.version += 1;
  flow.updatedAt = now();
}

function handleFlows({ method, body }: MockRequest, slug: string, rest: string[], sources: GraphSources): MockResponse {
  const list = flowsOf(slug);
  const labels = labelsOf(slug, sources);
  const [id, nested] = rest;
  if (!id && method === "GET") return ok(list.map((flow) => viewFlow(slug, flow, labels)));
  if (!id && method === "POST") {
    const invalid = rejected(createFlowSchema, body);
    if (invalid) return invalid;
    const input = createFlowSchema.parse(body);
    if (list.some((flow) => flow.name === input.name)) return fail(409, "ERR_FLOW_NAME_EXISTS");
    const flow: MockFlow = { id: nextId("flow"), name: input.name, description: input.description ?? "", nodes: [], edges: [], version: 0, createdAt: now(), updatedAt: now() };
    list.push(flow);
    return created(viewFlow(slug, flow, labels));
  }
  if (id === "palette" && method === "GET") return ok(palette(slug, sources));

  const flow = list.find((entry) => entry.id === id);
  if (!flow) return fail(404, "ERR_FLOW_NOT_FOUND");
  if (nested === "state" && method === "GET") return ok({ state: canvasState(flow) });
  if (nested === "canvas" && method === "PUT") return saveCanvas(slug, flow, body);
  if (nested === "layout" && method === "POST") {
    layout(flow);
    return ok(viewFlow(slug, flow, labels));
  }
  if (nested) return notHandled();
  if (method === "GET") return ok(viewFlow(slug, flow, labels));
  if (method === "PATCH") {
    const invalid = rejected(updateFlowSchema, body);
    if (invalid) return invalid;
    const input = updateFlowSchema.parse(body);
    if (input.name && list.some((other) => other.id !== flow.id && other.name === input.name)) return fail(409, "ERR_FLOW_NAME_EXISTS");
    if (input.name) flow.name = input.name;
    if (input.description !== undefined) flow.description = input.description ?? "";
    flow.updatedAt = now();
    return ok(viewFlow(slug, flow, labels));
  }
  // Deleting a flow takes no access away: its connections stay.
  if (method === "DELETE") {
    list.splice(list.indexOf(flow), 1);
    return ok();
  }
  return notHandled();
}

/** Answers the graph areas of a project, null for any other area. */
export function handleGraph(request: MockRequest, slug: string, area: string, rest: string[], sources: () => GraphSources): MockResponse | null {
  if (area === "functions") return handleFunctions(request, slug, rest);
  if (area === "connections") return handleConnections(request, slug, rest, sources());
  if (area === "actors") return handleActors(request, slug, rest);
  if (area === "workloads") return handleWorkloads(request, slug, rest);
  if (area === "flows") return handleFlows(request, slug, rest, sources());
  return null;
}

/** Search hits among functions, flows, actors and workloads. */
export function searchGraph(slug: string, q: string) {
  const hits: { type: "function" | "flow" | "actor" | "workload"; id: string; title: string; serviceId?: string }[] = [];
  for (const fn of functionsOf(slug)) if (fn.name.toLowerCase().includes(q)) hits.push({ type: "function", id: fn.id, title: fn.name, serviceId: fn.serviceId });
  for (const flow of flowsOf(slug)) if (flow.name.toLowerCase().includes(q)) hits.push({ type: "flow", id: flow.id, title: flow.name });
  for (const actor of actorsOf(slug)) if (actor.name.toLowerCase().includes(q)) hits.push({ type: "actor", id: actor.id, title: actor.name });
  for (const workload of state.workloads[slug] ?? []) if (workload.name.toLowerCase().includes(q)) hits.push({ type: "workload", id: workload.id, title: workload.name });
  return hits;
}
