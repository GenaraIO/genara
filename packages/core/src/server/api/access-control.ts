import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AUTHENTICATED_ACTOR_REF, effectiveAccess, rolePattern, type AccessLevel, type EffectiveAccess } from '@genara-io/model';
import { getDb } from '../../db';
import { collectActorNames, readGraph, type Fields, type WorkflowGraph } from '../../modeling/workflow-graph';
import type { Prisma, PrismaClient } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';
import { createWorkflowRow, readProjectGraphs, writeCanvas } from './workflow-support';

type Db = PrismaClient | Prisma.TransactionClient;
type ActorType = 'SERVICE' | 'NAMED_ACTOR' | 'ROLE' | 'AUTHENTICATED';
type Position = { x: number; y: number };

export type Caller = { kind: 'service'; serviceId: string } | { kind: 'actor'; name: string };
export type ArrowTarget =
  | { type: 'endpoint'; endpointId: string }
  | { type: 'database'; databaseId: string }
  | { type: 'externalTool'; toolId: string; endpointKey?: string };

export const WORLD_ACTOR = 'World';
const MAX_ROLES = 50;
const AUTO_DESCRIPTION = 'Created when access was granted outside a workflow. Delete it to take this access away.';
const COLUMN_X = 400;
const ROW_HEIGHT = 120;
const ACTOR_TYPES: readonly string[] = ['SERVICE', 'NAMED_ACTOR', 'ROLE', 'AUTHENTICATED'];
const ERR_ENDPOINT_NOT_FOUND = 'ERR_ENDPOINT_NOT_FOUND';

// A refusal thrown inside a transaction rolls it back and leaves as the response.
class Refusal extends Error {
  constructor(readonly response: ApiResponse) {
    super('refused');
  }
}

const actorTypeSchema = z.enum(['SERVICE', 'NAMED_ACTOR', 'ROLE', 'AUTHENTICATED']);

// A ROLE ref is a plain role name, an AUTHENTICATED one is always "*", and neither has a place for a description.
function checkActorRef(entry: { actorType: string; actorRef: string; description?: string }, ctx: z.RefinementCtx): void {
  if (entry.actorType === 'ROLE' && !rolePattern.test(entry.actorRef)) ctx.addIssue({ code: 'custom', path: ['actorRef'], message: 'ERR_ACCESS_ROLE_INVALID' });
  if (entry.actorType === 'AUTHENTICATED' && entry.actorRef !== AUTHENTICATED_ACTOR_REF) ctx.addIssue({ code: 'custom', path: ['actorRef'], message: 'ERR_ACCESS_AUTHENTICATED_REF_INVALID' });
  if ((entry.actorType === 'ROLE' || entry.actorType === 'AUTHENTICATED') && entry.description) ctx.addIssue({ code: 'custom', path: ['description'], message: 'ERR_ACCESS_DESCRIPTION_UNSUPPORTED' });
}

const upsertSchema = z
  .object({ endpointId: z.string().min(1), actorType: actorTypeSchema, actorRef: z.string().min(1).max(150), allowed: z.boolean(), description: z.string().max(500).optional() })
  .strict()
  .superRefine(checkActorRef);

const bulkSchema = z
  .object({ endpointIds: z.array(z.string().min(1)).min(1).max(500), actorType: actorTypeSchema, actorRef: z.string().min(1).max(150), allowed: z.boolean() })
  .strict()
  .superRefine(checkActorRef);

const querySchema = z
  .object({
    actorType: actorTypeSchema.optional(),
    actorRef: z.string().min(1).max(150).optional(),
    endpointId: z.string().min(1).optional(),
    serviceId: z.string().min(1).optional(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']).optional(),
    // A fragment of an endpoint path: word characters and - . : { } / * only.
    path: z.string().trim().max(200).regex(/^[\w\-.:{}/*]*$/, 'INVALID_CHARACTERS').optional(),
    allowed: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

// Ids of derived entries: endpoint, actor type and actor ref, joined by "~", which none of them contains.
const buildEntryId = (endpointId: string, actorType: string, actorRef: string): string => `${endpointId}~${actorType}~${actorRef}`;

// A tool element without an endpointKey is a different element from the same tool with one.
const isSameElement = (entry: Fields, fields: Fields): boolean =>
  Object.entries(fields).every(([key, value]) => key === 'position' || entry[key] === value) &&
  (fields.type !== 'externalTool' || fields.endpointKey !== undefined || entry.endpointKey === undefined);

const findElement = (elements: WorkflowGraph['elements'], fields: Fields): string | undefined => Object.entries(elements).find(([, entry]) => isSameElement(entry, fields))?.[0];

function claimElement(elements: WorkflowGraph['elements'], fields: Fields, position: Position): string {
  const known = findElement(elements, fields);
  if (known) return known;
  const id = randomUUID();
  elements[id] = { ...fields, position };
  return id;
}

/** The access the workflow arrows grant, with the workflow names. */
export async function readProjectAccess(db: Db, projectId: string): Promise<EffectiveAccess & { workflowNames: Record<string, string> }> {
  const [graphs, endpoints, processes] = await Promise.all([
    readProjectGraphs(db, projectId),
    db.endpoint.findMany({ where: { project_id: projectId }, select: { id: true, service_id: true } }),
    db.process.findMany({ where: { project_id: projectId }, select: { id: true, service_id: true } }),
  ]);
  const derived = effectiveAccess({
    workflows: Object.fromEntries(graphs.map(({ id, name, graph }) => [id, { name, ...graph } as Parameters<typeof effectiveAccess>[0]['workflows'][string]])),
    endpoints: Object.fromEntries(endpoints.map((endpoint) => [endpoint.id, { serviceId: endpoint.service_id }])),
    processes: Object.fromEntries(processes.map((process) => [process.id, { serviceId: process.service_id }])),
  });
  return { ...derived, workflowNames: Object.fromEntries(graphs.map(({ id, name }) => [id, name])) };
}

async function readCallerLabel(db: Db, projectId: string, caller: Caller): Promise<string> {
  if (caller.kind === 'actor') return caller.name;
  const service = await db.service.findFirst({ where: { id: caller.serviceId, project_id: projectId }, select: { name: true } });
  return service?.name ?? caller.serviceId;
}

// The service's first endpoint by path, else its first process: a stable choice, so a second grant joins the first.
async function readOrigin(db: Db, projectId: string, caller: Caller): Promise<Fields> {
  if (caller.kind === 'actor') return { type: 'actor', name: caller.name };
  const endpoint = await db.endpoint.findFirst({ where: { project_id: projectId, service_id: caller.serviceId }, orderBy: [{ path: 'asc' }, { method: 'asc' }, { id: 'asc' }], select: { id: true } });
  if (endpoint) return { type: 'endpoint', endpointId: endpoint.id };
  const process = await db.process.findFirst({ where: { project_id: projectId, service_id: caller.serviceId }, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true } });
  if (process) return { type: 'process', processId: process.id };
  throw new Refusal(failure(422, 'ERR_SERVICE_HAS_NO_ENDPOINT'));
}

async function findAutoWorkflow(db: Db, projectId: string, label: string) {
  return db.workflow.findFirst({ where: { project_id: projectId, name: `Accesses of ${label}` } });
}

/** Draws caller -> target at the given level in "Accesses of <caller>", created on first use; an existing arrow takes the level. */
export async function drawArrow(tx: Prisma.TransactionClient, projectId: string, caller: Caller, target: ArrowTarget, access?: AccessLevel): Promise<{ workflowId: string }> {
  const origin = await readOrigin(tx, projectId, caller);
  const label = await readCallerLabel(tx, projectId, caller);
  const workflow = (await findAutoWorkflow(tx, projectId, label)) ?? (await createWorkflowRow(tx, projectId, `Accesses of ${label}`, AUTO_DESCRIPTION));
  const graph = structuredClone(readGraph(workflow));
  const { elements, connectors } = graph;
  const originId = claimElement(elements, origin, { x: 0, y: 0 });
  const targetId = claimElement(elements, target, { x: COLUMN_X, y: Object.keys(elements).length * ROW_HEIGHT });
  const level = target.type === 'database' ? (access ?? 'readwrite') : undefined;
  const known = Object.values(connectors).find((entry) => entry.originId === originId && entry.destinationId === targetId);
  if (known) {
    if (level) known.access = level;
  } else {
    connectors[randomUUID()] = { originId, destinationId: targetId, ...(level ? { access: level } : {}) };
  }
  await writeCanvas(tx, projectId, workflow.id, graph);
  return { workflowId: workflow.id };
}

// The workflows that still draw caller -> target after a withdraw.
function listRemainingWorkflows(access: Awaited<ReturnType<typeof readProjectAccess>>, caller: Caller, target: ArrowTarget): string[] {
  const serviceId = caller.kind === 'service' ? caller.serviceId : undefined;
  const ids =
    target.type === 'endpoint'
      ? access.calls.find((call) => call.endpointId === target.endpointId && (caller.kind === 'actor' ? call.actorType === 'NAMED_ACTOR' && call.actorRef === caller.name : call.actorRef === serviceId))?.workflowIds
      : target.type === 'externalTool'
        ? access.toolTargets.find((entry) => entry.toolId === target.toolId && entry.endpointKey === target.endpointKey && entry.actorType === 'SERVICE' && entry.actorRef === serviceId)?.workflowIds
        : access.resources.find((entry) => entry.serviceId === serviceId && entry.kind === target.type && entry.resourceId === target.databaseId)?.workflowIds;
  return (ids ?? []).map((id) => access.workflowNames[id] ?? id);
}

/** Removes caller -> target from "Accesses of <caller>"; returns the names of the other workflows that still draw it, so the access stands. */
export async function withdrawArrow(tx: Prisma.TransactionClient, projectId: string, caller: Caller, target: ArrowTarget): Promise<string[]> {
  const workflow = await findAutoWorkflow(tx, projectId, await readCallerLabel(tx, projectId, caller));
  if (workflow) {
    const graph = structuredClone(readGraph(workflow));
    const { elements, connectors } = graph;
    const origin = caller.kind === 'actor' ? { type: 'actor', name: caller.name } : undefined;
    const targetId = findElement(elements, target);
    let removed = false;
    if (targetId) {
      for (const [id, entry] of Object.entries(connectors)) {
        if (entry.destinationId !== targetId) continue;
        const from = elements[entry.originId as string];
        if (from && (origin ? isSameElement(from, origin) : true)) {
          delete connectors[id];
          removed = true;
        }
      }
      if (!Object.values(connectors).some((entry) => entry.destinationId === targetId)) {
        delete elements[targetId];
        removed = true;
      }
    }
    if (removed) await writeCanvas(tx, projectId, workflow.id, graph);
  }
  return listRemainingWorkflows(await readProjectAccess(tx, projectId), caller, target);
}

const findEndpointInProject = (db: Db, projectId: string, endpointId: string) => db.endpoint.findFirst({ where: { id: endpointId, project_id: projectId } });

const readRoles = (value: unknown): string[] => (Array.isArray(value) ? value.filter((role): role is string => typeof role === 'string') : []);

// A NAMED_ACTOR ref is World or a workflow actor name; ROLE and AUTHENTICATED refs are checked by the schema.
async function assertActorRefValid(db: Db, projectId: string, actorType: ActorType, actorRef: string): Promise<void> {
  if (actorType === 'ROLE' || actorType === 'AUTHENTICATED') return;
  if (actorType === 'SERVICE') {
    if (!(await db.service.findFirst({ where: { id: actorRef, project_id: projectId }, select: { id: true } }))) throw new Refusal(notFound('ERR_SERVICE_NOT_FOUND'));
    return;
  }
  if (actorRef === WORLD_ACTOR) return;
  const names = collectActorNames((await readProjectGraphs(db, projectId)).map((entry) => entry.graph));
  if (!names.includes(actorRef)) throw new Refusal(failure(400, 'ERR_ACCESS_ACTOR_INVALID'));
}

// Refused before any write: an endpoint that lacks the role and already holds the most roles one may hold.
async function assertRoomForRole(db: Db, projectId: string, endpointIds: string[], role: string): Promise<void> {
  const rows = await db.endpoint.findMany({ where: { id: { in: endpointIds }, project_id: projectId }, select: { allowed_roles: true } });
  if (rows.some((row) => !readRoles(row.allowed_roles).includes(role) && readRoles(row.allowed_roles).length >= MAX_ROLES)) throw new Refusal(failure(400, 'ERR_ACCESS_ROLE_LIMIT'));
}

async function applyRole(tx: Prisma.TransactionClient, projectId: string, endpointId: string, role: string, allowed: boolean): Promise<void> {
  const row = await findEndpointInProject(tx, projectId, endpointId);
  if (!row) return;
  const roles = readRoles(row.allowed_roles);
  const next = allowed ? (roles.includes(role) ? roles : [...roles, role]) : roles.filter((each) => each !== role);
  if (next.length === roles.length) return;
  if (next.length > MAX_ROLES) throw new Refusal(failure(400, 'ERR_ACCESS_ROLE_LIMIT'));
  await tx.endpoint.update({ where: { id: endpointId }, data: { allowed_roles: next, updated_at: new Date() } });
}

// Allowing stores true; disallowing removes the entry, the deny-all marker (stored false) included.
async function applyAuthenticated(tx: Prisma.TransactionClient, projectId: string, endpointId: string, allowed: boolean): Promise<void> {
  await tx.endpoint.updateMany({ where: { id: endpointId, project_id: projectId }, data: { authenticated_access: allowed ? true : null, updated_at: new Date() } });
}

// Returns the other workflows that still draw a withdrawn arrow; empty when the change stands alone.
async function applyEntry(tx: Prisma.TransactionClient, projectId: string, endpointId: string, actorType: ActorType, actorRef: string, allowed: boolean): Promise<string[]> {
  if (actorType === 'ROLE') {
    await applyRole(tx, projectId, endpointId, actorRef, allowed);
    return [];
  }
  if (actorType === 'AUTHENTICATED') {
    await applyAuthenticated(tx, projectId, endpointId, allowed);
    return [];
  }
  const caller: Caller = actorType === 'SERVICE' ? { kind: 'service', serviceId: actorRef } : { kind: 'actor', name: actorRef };
  const target = { type: 'endpoint' as const, endpointId };
  if (allowed) {
    await drawArrow(tx, projectId, caller, target);
    return [];
  }
  return withdrawArrow(tx, projectId, caller, target);
}

const buildStillDrawn = (workflows: string[]): ApiResponse => failure(409, 'ERR_ACCESS_DRAWN_IN_WORKFLOWS', { workflows: workflows.join(', ') });

type Entry = { id: string; endpointId: string; actorType: ActorType; actorRef: string; allowed: boolean; description: string; workflows: { id: string; name: string }[] };

// Arrow-drawn calls, then roles (stored on the endpoint), then the AUTHENTICATED marker (true allows, false denies all).
async function readEntries(db: Db, projectId: string): Promise<Entry[]> {
  const [access, endpoints] = await Promise.all([readProjectAccess(db, projectId), db.endpoint.findMany({ where: { project_id: projectId }, select: { id: true, allowed_roles: true, authenticated_access: true } })]);
  const authenticated: Entry[] = endpoints
    .filter((endpoint) => typeof endpoint.authenticated_access === 'boolean')
    .map((endpoint) => ({ id: buildEntryId(endpoint.id, 'AUTHENTICATED', AUTHENTICATED_ACTOR_REF), endpointId: endpoint.id, actorType: 'AUTHENTICATED', actorRef: AUTHENTICATED_ACTOR_REF, allowed: endpoint.authenticated_access === true, description: '', workflows: [] }));
  const roles: Entry[] = endpoints.flatMap((endpoint) =>
    readRoles(endpoint.allowed_roles).sort().map((role): Entry => ({ id: buildEntryId(endpoint.id, 'ROLE', role), endpointId: endpoint.id, actorType: 'ROLE', actorRef: role, allowed: true, description: '', workflows: [] })),
  );
  const calls: Entry[] = access.calls.map((call) => {
    const workflows = call.workflowIds.map((id) => ({ id, name: access.workflowNames[id] ?? id }));
    return { id: buildEntryId(call.endpointId, call.actorType, call.actorRef), endpointId: call.endpointId, actorType: call.actorType, actorRef: call.actorRef, allowed: true, description: `Drawn in ${workflows.map((workflow) => workflow.name).join(', ')}`, workflows };
  });
  return [...calls, ...roles, ...authenticated];
}

async function readMatrix(project: ProjectRow): Promise<ApiResponse> {
  const db = getDb();
  const [services, endpoints, entries, graphs] = await Promise.all([
    db.service.findMany({ where: { project_id: project.id }, select: { id: true, name: true }, orderBy: { created_at: 'asc' } }),
    db.endpoint.findMany({ where: { project_id: project.id }, select: { id: true, name: true, method: true, path: true, service_id: true }, orderBy: { created_at: 'asc' } }),
    readEntries(db, project.id),
    readProjectGraphs(db, project.id),
  ]);
  const serviceActors = services.map((service) => ({ type: 'SERVICE', ref: service.id, label: service.name }));
  const namedActors = [...new Set([WORLD_ACTOR, ...collectActorNames(graphs.map((entry) => entry.graph))])].map((name) => ({ type: 'NAMED_ACTOR', ref: name, label: name }));
  const roleActors = [...new Set(entries.filter((entry) => entry.actorType === 'ROLE').map((entry) => entry.actorRef))].sort().map((role) => ({ type: 'ROLE', ref: role, label: role }));
  // Always offered, like World: any endpoint can be opened to every valid token.
  const authenticatedActor = { type: 'AUTHENTICATED', ref: AUTHENTICATED_ACTOR_REF, label: 'Authenticated' };
  return ok({
    endpoints: endpoints.map((endpoint) => ({ id: endpoint.id, name: endpoint.name, method: endpoint.method, path: endpoint.path, serviceId: endpoint.service_id })),
    actors: [...serviceActors, ...namedActors, authenticatedActor, ...roleActors],
    entries,
  });
}

// Only stored access is listed: an endpoint without an entry for an actor is "not allowed".
async function queryEntries(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(querySchema, Object.fromEntries(request.query));
  if ('response' in parsed) return parsed.response;
  const q = parsed.value;
  const db = getDb();
  const [entries, endpoints, services] = await Promise.all([
    readEntries(db, project.id),
    db.endpoint.findMany({ where: { project_id: project.id }, select: { id: true, name: true, method: true, path: true, service_id: true } }),
    db.service.findMany({ where: { project_id: project.id }, select: { id: true, name: true } }),
  ]);
  const endpointById = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
  const serviceName = new Map(services.map((service) => [service.id, service.name]));
  const path = q.path?.toLowerCase();
  const items = entries
    .filter((entry) => q.allowed === undefined || entry.allowed === q.allowed)
    .filter((entry) => !q.actorType || entry.actorType === q.actorType)
    .filter((entry) => !q.actorRef || entry.actorRef === q.actorRef)
    .filter((entry) => !q.endpointId || entry.endpointId === q.endpointId)
    .flatMap((entry) => {
      const endpoint = endpointById.get(entry.endpointId);
      return endpoint ? [{ entry, endpoint }] : [];
    })
    .filter(({ endpoint }) => !q.serviceId || endpoint.service_id === q.serviceId)
    .filter(({ endpoint }) => !q.method || endpoint.method === q.method)
    .filter(({ endpoint }) => !path || endpoint.path.toLowerCase().includes(path))
    .sort((a, b) => a.endpoint.path.localeCompare(b.endpoint.path) || a.entry.actorRef.localeCompare(b.entry.actorRef));
  return ok({
    total: items.length,
    items: items.slice(q.offset, q.offset + q.limit).map(({ entry, endpoint }) => ({
      id: entry.id,
      actorType: entry.actorType,
      actorRef: entry.actorRef,
      actorLabel: entry.actorType === 'SERVICE' ? (serviceName.get(entry.actorRef) ?? entry.actorRef) : entry.actorRef,
      allowed: entry.allowed,
      description: entry.description,
      workflows: entry.workflows,
      endpoint: { id: endpoint.id, name: endpoint.name, method: endpoint.method, path: endpoint.path, serviceId: endpoint.service_id, serviceName: serviceName.get(endpoint.service_id) ?? '' },
    })),
  });
}

// Runs the writes in one transaction; a refusal inside rolls it back, a still-drawn arrow answers after the commit like the SaaS.
async function runChange(change: (tx: Prisma.TransactionClient) => Promise<{ body: unknown; drawn: string[] }>): Promise<ApiResponse> {
  try {
    const { body, drawn } = await getDb().$transaction(change);
    return drawn.length > 0 ? buildStillDrawn(drawn) : ok(body);
  } catch (error) {
    if (error instanceof Refusal) return error.response;
    throw error;
  }
}

async function upsertEntry(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(upsertSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { endpointId, actorType, actorRef, allowed } = parsed.value;
  return runChange(async (tx) => {
    if (!(await findEndpointInProject(tx, project.id, endpointId))) throw new Refusal(notFound(ERR_ENDPOINT_NOT_FOUND));
    await assertActorRefValid(tx, project.id, actorType, actorRef);
    if (actorType === 'ROLE' && allowed) await assertRoomForRole(tx, project.id, [endpointId], actorRef);
    const drawn = await applyEntry(tx, project.id, endpointId, actorType, actorRef, allowed);
    return { body: { id: buildEntryId(endpointId, actorType, actorRef), endpointId, actorType, actorRef, allowed, description: '', workflows: [] }, drawn };
  });
}

// One actor, many endpoints: what a row group or an MCP "allow all of service X" needs.
async function bulkSetEntries(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(bulkSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { actorType, actorRef, allowed } = parsed.value;
  const endpointIds = [...new Set(parsed.value.endpointIds)];
  return runChange(async (tx) => {
    if ((await tx.endpoint.count({ where: { id: { in: endpointIds }, project_id: project.id } })) !== endpointIds.length) throw new Refusal(notFound(ERR_ENDPOINT_NOT_FOUND));
    await assertActorRefValid(tx, project.id, actorType, actorRef);
    if (actorType === 'ROLE' && allowed) await assertRoomForRole(tx, project.id, endpointIds, actorRef);
    for (const endpointId of endpointIds) {
      const drawn = await applyEntry(tx, project.id, endpointId, actorType, actorRef, allowed);
      if (drawn.length > 0) return { body: undefined, drawn };
    }
    return { body: { updated: endpointIds.length }, drawn: [] };
  });
}

async function removeEntry(project: ProjectRow, id: string): Promise<ApiResponse> {
  const [endpointId, actorType, actorRef] = id.split('~');
  const known = (await readEntries(getDb(), project.id)).some((entry) => entry.id === id);
  if (!known || !endpointId || !actorType || !ACTOR_TYPES.includes(actorType) || !actorRef) return notFound('ERR_ACCESS_ENTRY_NOT_FOUND');
  return runChange(async (tx) => ({ body: { success: true }, drawn: await applyEntry(tx, project.id, endpointId, actorType as ActorType, actorRef, false) }));
}

/** Answers project/<key>/access-control/...: the access list, derived from the workflow arrows. */
export async function handleAccessControl(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [area, id] = request.segments;
  const { method } = request;
  if (area === 'matrix') return method === 'GET' ? readMatrix(project) : null;
  if (area !== 'entries') return null;
  if (!id) {
    if (method === 'GET') return queryEntries(project, request);
    return method === 'PUT' ? upsertEntry(project, request) : null;
  }
  if (id === 'bulk') return method === 'PUT' ? bulkSetEntries(project, request) : null;
  return method === 'DELETE' ? removeEntry(project, id) : null;
}
