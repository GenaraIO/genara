import { randomUUID } from 'node:crypto';
import { SIGNED_IN_ACTOR_NAME, WORLD_ACTOR_NAME, connectionIdOf, effectiveAccess, pairAllowed, ONE_WAY_TYPES, type AccessLevel, type EffectiveAccess, type ElementRef } from '@genara-io/model';
import { recordVersion } from '../../history';
import { cutGraph, fromRef, readAccess, readFlowGraph, toRef, viewRef, type ConnectionRow, type FlowGraph, type Labelled, type RefLabels } from '../../modeling/flow-graph';
import { buildFlowSnapshot } from '../../modeling/views';
import type { Prisma, PrismaClient } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';

export type Db = PrismaClient | Prisma.TransactionClient;

const ACCESS_RANK: Record<AccessLevel, number> = { read: 1, readwrite: 2 };

/** What every end of a connection can point at, with the label the canvas and the lists show. */
export async function readRefLabels(db: Db, projectId: string): Promise<RefLabels> {
  const where = { project_id: projectId };
  const [endpoints, functions, events, cronJobs, databases, tools, actors, services] = await Promise.all([
    db.endpoint.findMany({ where, select: { id: true, method: true, path: true, service_id: true, service: { select: { name: true } } } }),
    db.serviceFunction.findMany({ where, select: { id: true, name: true, service_id: true, service: { select: { name: true } } } }),
    db.event.findMany({ where, select: { id: true, name: true } }),
    db.cronJob.findMany({ where, select: { id: true, name: true, schedule: true, timezone: true } }),
    db.database.findMany({ where, select: { id: true, name: true } }),
    db.externalTool.findMany({ where, select: { id: true, name: true } }),
    db.actor.findMany({ where, select: { id: true, name: true, identity_kind: true, role: true } }),
    db.service.findMany({ where, select: { id: true, name: true } }),
  ]);
  const refs = new Map<string, Labelled>();
  for (const row of endpoints) refs.set(`endpoint:${row.id}`, { label: `${row.method} ${row.path}`, detail: row.service.name, serviceId: row.service_id });
  for (const row of functions) refs.set(`function:${row.id}`, { label: row.name, detail: row.service.name, serviceId: row.service_id });
  for (const row of events) refs.set(`event:${row.id}`, { label: row.name, detail: 'Event' });
  for (const row of cronJobs) refs.set(`cronJob:${row.id}`, { label: row.name, detail: `${row.schedule} · ${row.timezone}` });
  for (const row of databases) refs.set(`database:${row.id}`, { label: row.name, detail: 'Database' });
  for (const row of tools) refs.set(`externalTool:${row.id}`, { label: row.name, detail: 'Tool' });
  for (const row of actors) refs.set(`actor:${row.id}`, { label: row.name, detail: row.identity_kind === 'role' ? `Role ${row.role}` : row.identity_kind === 'public' ? 'Anyone' : 'Any signed-in caller' });
  return { refs, services: new Map(services.map((row) => [row.id, row.name])) };
}

export const refExists = (labels: RefLabels, ref: ElementRef): boolean => labels.refs.has(`${ref.type}:${ref.id}`);

/** Every flow of the project, oldest first. */
export async function readProjectFlows(db: Db, projectId: string): Promise<{ id: string; name: string; graph: FlowGraph }[]> {
  const rows = await db.flow.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'asc' } });
  return rows.map((row) => ({ id: row.id, name: row.name, graph: readFlowGraph(row) }));
}

/** The connections with an end on one of the ids. */
export function findConnectionsOf(db: Db, projectId: string, ids: string[]): Promise<ConnectionRow[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return db.connection.findMany({ where: { project_id: projectId, OR: [{ from_id: { in: ids } }, { to_id: { in: ids } }] }, orderBy: { created_at: 'asc' } });
}

const describeConnection = (row: ConnectionRow, labels: RefLabels): string => {
  const name = (ref: ElementRef) => viewRef(ref, labels).label || ref.id;
  return `${name(fromRef(row))} → ${name(toRef(row))}`;
};

/** What deleting the elements takes along: their connections, and the flows that draw an element or one of the connections. */
export async function readConnectionGroups(db: Db, projectId: string, ids: string[]) {
  const [connections, labels, flows] = await Promise.all([findConnectionsOf(db, projectId, ids), readRefLabels(db, projectId), readProjectFlows(db, projectId)]);
  const wanted = new Set(ids);
  const connectionIds = new Set(connections.map((row) => row.id));
  const drawing = flows.filter(({ graph }) => Object.values(graph.nodes).some((node) => wanted.has(node.ref.id)) || Object.values(graph.edges).some((edge) => connectionIds.has(edge.connectionId)));
  return [
    { type: 'connection', label: 'Connections', items: connections.map((row) => ({ id: row.id, label: describeConnection(row, labels) })) },
    { type: 'flow', label: 'Flows', items: drawing.map((row) => ({ id: row.id, label: row.name })) },
  ];
}

/** Writes a flow's graph, a new canvas version and a history entry. */
async function writeFlowGraph(tx: Prisma.TransactionClient, projectId: string, flowId: string, graph: FlowGraph) {
  const updated = await tx.flow.update({
    where: { id: flowId },
    data: { nodes: graph.nodes as Prisma.InputJsonValue, edges: graph.edges as Prisma.InputJsonValue, canvas_version: { increment: 1 }, updated_at: new Date() },
  });
  await recordVersion(tx, { projectId, entityType: 'FLOW', entityId: flowId, entityName: updated.name, action: 'UPDATED', state: buildFlowSnapshot(updated) });
  return updated;
}

/** Takes the connections out of every flow that draws them; nothing else changes. Returns the flows changed. */
export async function cutConnectionsFromFlows(tx: Prisma.TransactionClient, projectId: string, connectionIds: string[]): Promise<number> {
  if (connectionIds.length === 0) return 0;
  return cutFromFlows(tx, projectId, new Set(), new Set(connectionIds));
}

async function cutFromFlows(tx: Prisma.TransactionClient, projectId: string, ids: ReadonlySet<string>, connectionIds: ReadonlySet<string>): Promise<number> {
  let changed = 0;
  for (const flow of await readProjectFlows(tx, projectId)) {
    const { graph, count } = cutGraph(flow.graph, ids, connectionIds);
    if (count === 0) continue;
    await writeFlowGraph(tx, projectId, flow.id, graph);
    changed += 1;
  }
  return changed;
}

/** Deletes the connections of the elements and takes them, their nodes and edges, out of every flow: an element is going. */
export async function cutElements(tx: Prisma.TransactionClient, projectId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const connections = await findConnectionsOf(tx, projectId, ids);
  await cutFromFlows(tx, projectId, new Set(ids), new Set(connections.map((row) => row.id)));
  for (const row of connections) await recordVersion(tx, { projectId, entityType: 'CONNECTION', entityId: row.id, entityName: row.id, action: 'DELETED', state: null });
  await tx.connection.deleteMany({ where: { id: { in: connections.map((row) => row.id) } } });
}

/** The pair in the direction it is allowed in: a one-way kind sits at its only end, so a reversed pair turns around. */
export function orientPair(from: ElementRef, to: ElementRef): { from: ElementRef; to: ElementRef } | null {
  if (pairAllowed(from.type, to.type)) return { from, to };
  const oneWay = ONE_WAY_TYPES.includes(from.type) || ONE_WAY_TYPES.includes(to.type);
  return oneWay && pairAllowed(to.type, from.type) ? { from: to, to: from } : null;
}

export const connectionSnapshot = (row: ConnectionRow) => ({ id: row.id, from: fromRef(row), to: toRef(row), ...(row.access ? { access: row.access } : {}) });

/**
 * The connection between the two ends, created or found; an access given raises a database connection to it, never
 * lowers it (the higher level wins, as two arrows did), unless `exact` asks for this very level. `created` says whether
 * it is new, `changed` whether its access moved.
 */
export async function upsertConnection(tx: Prisma.TransactionClient, projectId: string, from: ElementRef, to: ElementRef, access?: AccessLevel, exact = false): Promise<{ row: ConnectionRow; created: boolean; changed: boolean }> {
  const id = connectionIdOf(from, to);
  const level = to.type === 'database' ? (access ?? (exact ? 'readwrite' : undefined)) : undefined;
  const existing = await tx.connection.findFirst({ where: { id, project_id: projectId } });
  if (existing) {
    const current = existing.access === 'read' ? 'read' : 'readwrite';
    if (!level || level === current || (!exact && ACCESS_RANK[level] < ACCESS_RANK[current])) return { row: existing, created: false, changed: false };
    const row = await tx.connection.update({ where: { id }, data: { access: level === 'readwrite' ? null : level, updated_at: new Date() } });
    await recordVersion(tx, { projectId, entityType: 'CONNECTION', entityId: id, entityName: id, action: 'UPDATED', state: connectionSnapshot(row) });
    return { row, created: false, changed: true };
  }
  const now = new Date();
  const row = await tx.connection.create({
    data: {
      id, project_id: projectId,
      from_type: from.type, from_id: from.id, from_endpoint_key: from.endpointKey ?? null,
      to_type: to.type, to_id: to.id, to_endpoint_key: to.endpointKey ?? null,
      // Absent means readwrite, as in the spec.
      access: level === 'read' ? 'read' : null,
      created_at: now, updated_at: now,
    },
  });
  await recordVersion(tx, { projectId, entityType: 'CONNECTION', entityId: id, entityName: id, action: 'CREATED', state: connectionSnapshot(row) });
  return { row, created: true, changed: false };
}

/** World and Signed in, which every project has: made when missing. */
export async function ensureBuiltInActors(db: Db, projectId: string): Promise<void> {
  const now = new Date();
  for (const [name, kind] of [[WORLD_ACTOR_NAME, 'public'], [SIGNED_IN_ACTOR_NAME, 'authenticated']] as const) {
    if (await db.actor.findFirst({ where: { project_id: projectId, identity_kind: kind }, select: { id: true } })) continue;
    await db.actor.upsert({
      where: { project_id_name: { project_id: projectId, name } },
      create: { id: randomUUID(), project_id: projectId, name, identity_kind: kind, created_at: now, updated_at: now },
      update: {},
    });
  }
}

const identityOf = (row: { identity_kind: string; role: string | null }) =>
  row.identity_kind === 'role' ? { kind: 'role' as const, role: row.role ?? '' } : { kind: row.identity_kind === 'public' ? ('public' as const) : ('authenticated' as const) };

const readServiceIds = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);

/** What the connections grant, derived as the plugins read it at render, with the flow names. */
export async function readProjectAccess(db: Db, projectId: string): Promise<EffectiveAccess & { flowNames: Record<string, string> }> {
  const where = { project_id: projectId };
  const [connections, flows, endpoints, functions, actors, workloads, databases, tools, events, cronJobs] = await Promise.all([
    db.connection.findMany({ where }),
    readProjectFlows(db, projectId),
    db.endpoint.findMany({ where, select: { id: true, service_id: true } }),
    db.serviceFunction.findMany({ where, select: { id: true, service_id: true } }),
    db.actor.findMany({ where, select: { id: true, name: true, identity_kind: true, role: true } }),
    db.workload.findMany({ where, select: { id: true, name: true, service_ids: true } }),
    db.database.findMany({ where, select: { id: true } }),
    db.externalTool.findMany({ where, select: { id: true } }),
    db.event.findMany({ where, select: { id: true } }),
    db.cronJob.findMany({ where, select: { id: true, name: true, schedule: true, timezone: true } }),
  ]);
  const present = (rows: { id: string }[]) => Object.fromEntries(rows.map((row) => [row.id, {}]));
  const derived = effectiveAccess({
    connections: Object.fromEntries(connections.map((row) => [row.id, { from: fromRef(row), to: toRef(row), ...(readAccess(row.access) ? { access: readAccess(row.access) } : {}) }])),
    flows: Object.fromEntries(flows.map(({ id, graph }) => [id, graph])),
    endpoints: Object.fromEntries(endpoints.map((row) => [row.id, { serviceId: row.service_id }])),
    functions: Object.fromEntries(functions.map((row) => [row.id, { serviceId: row.service_id }])),
    actors: Object.fromEntries(actors.map((row) => [row.id, { name: row.name, identity: identityOf(row) }])),
    workloads: Object.fromEntries(workloads.map((row) => [row.id, { name: row.name, serviceIds: readServiceIds(row.service_ids) }])),
    databases: present(databases),
    externalTools: present(tools),
    events: present(events),
    cronJobs: Object.fromEntries(cronJobs.map((row) => [row.id, { name: row.name, schedule: row.schedule, timezone: row.timezone }])),
  });
  return { ...derived, flowNames: Object.fromEntries(flows.map(({ id, name }) => [id, name])) };
}
