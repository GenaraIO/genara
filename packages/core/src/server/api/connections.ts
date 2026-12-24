import type { ElementRef } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { buildConnectionView, buildServiceDependencies, flowsByConnection, fromRef, toRef, type ConnectionRow } from '../../modeling/flow-graph';
import { bulkConnectionSchema, connectionQuerySchema, createConnectionSchema } from '../../schemas/connection';
import { drawOnFlow, withRefusals } from './flows';
import { cutConnectionsFromFlows, orientPair, readProjectFlows, readRefLabels, refExists, upsertConnection } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_CONNECTION_NOT_FOUND';
const IN_FLOWS = 'ERR_CONNECTION_IN_FLOWS';

async function readViews(projectId: string, rows: ConnectionRow[]) {
  const [labels, flows] = await Promise.all([readRefLabels(getDb(), projectId), readProjectFlows(getDb(), projectId)]);
  const drawn = flowsByConnection(flows);
  return rows.map((row) => buildConnectionView(row, labels, drawn));
}

async function listConnections(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(connectionQuerySchema, Object.fromEntries(request.query));
  if ('response' in parsed) return parsed.response;
  const { of, flow, unflowed } = parsed.value;
  const rows = await getDb().connection.findMany({
    where: { project_id: project.id, ...(of ? { OR: [{ from_id: of }, { to_id: of }] } : {}) },
    orderBy: { created_at: 'asc' },
  });
  let views = await readViews(project.id, rows);
  if (flow) views = views.filter((view) => view.flows.some((entry) => entry.id === flow));
  if (unflowed === 'true') views = views.filter((view) => view.flows.length === 0);
  return ok(views);
}

/** Both ends exist, the pair is allowed (turned when a one-way kind was given first) and only a database end has a level. */
async function checkPair(projectId: string, from: ElementRef, to: ElementRef, access?: string): Promise<{ from: ElementRef; to: ElementRef } | ApiResponse> {
  const labels = await readRefLabels(getDb(), projectId);
  if (!refExists(labels, from) || !refExists(labels, to)) return failure(404, 'ERR_CONNECTION_END_NOT_FOUND', { from, to });
  const pair = orientPair(from, to);
  if (!pair) return failure(422, 'ERR_CONNECTION_PAIR_NOT_ALLOWED', { from: from.type, to: to.type });
  if (access && pair.to.type !== 'database') return failure(422, 'ERR_CONNECTION_ACCESS_ONLY_DATABASE');
  return pair;
}

async function createConnection(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createConnectionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { access, flowId } = parsed.value;
  const pair = await checkPair(project.id, parsed.value.from, parsed.value.to, access);
  if ('status' in pair) return pair;
  return withRefusals(async () => {
    const result = await getDb().$transaction(async (tx) => {
      const upserted = await upsertConnection(tx, project.id, pair.from, pair.to, access);
      if (flowId) await drawOnFlow(tx, project.id, flowId, [{ id: upserted.row.id, ...pair }]);
      return upserted;
    });
    const [view] = await readViews(project.id, [result.row]);
    return result.created ? created({ connection: view, created: true }) : ok({ connection: view, created: false });
  });
}

/** Every receiver of the service as it is now, its endpoints and functions, that the caller may be connected to. */
async function readReceivers(projectId: string, serviceId: string, from: ElementRef): Promise<ElementRef[] | ApiResponse> {
  const db = getDb();
  if (!(await db.service.findFirst({ where: { id: serviceId, project_id: projectId }, select: { id: true } }))) return notFound('ERR_SERVICE_NOT_FOUND');
  const [endpoints, functions] = await Promise.all([
    db.endpoint.findMany({ where: { project_id: projectId, service_id: serviceId }, orderBy: [{ path: 'asc' }, { method: 'asc' }], select: { id: true } }),
    db.serviceFunction.findMany({ where: { project_id: projectId, service_id: serviceId }, orderBy: { name: 'asc' }, select: { id: true } }),
  ]);
  const receivers: ElementRef[] = [...endpoints.map((row) => ({ type: 'endpoint' as const, id: row.id })), ...functions.map((row) => ({ type: 'function' as const, id: row.id }))];
  // The caller itself is no receiver of its own connection.
  const allowed = receivers.filter((ref) => ref.id !== from.id && orientPair(from, ref)?.from === from);
  return allowed.length > 0 ? allowed : failure(422, 'ERR_SERVICE_HAS_NO_RECEIVER');
}

// Grant everything: the caller to every endpoint and function of the service; a receiver made later gets nothing.
async function grantAll(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(bulkConnectionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { from, serviceId, flowId } = parsed.value;
  if (!refExists(await readRefLabels(getDb(), project.id), from)) return failure(404, 'ERR_CONNECTION_END_NOT_FOUND', { from });
  const receivers = await readReceivers(project.id, serviceId, from);
  if (!Array.isArray(receivers)) return receivers;
  return withRefusals(async () => {
    const results = await getDb().$transaction(async (tx) => {
      const upserted = [];
      for (const to of receivers) upserted.push(await upsertConnection(tx, project.id, from, to));
      if (flowId) await drawOnFlow(tx, project.id, flowId, upserted.map(({ row }) => ({ id: row.id, from: fromRef(row), to: toRef(row) })));
      return upserted;
    });
    const made = results.filter((entry) => entry.created).length;
    return ok({ created: made, existing: results.length - made, removed: 0, connections: await readViews(project.id, results.map((entry) => entry.row)) });
  });
}

/** The flows that draw the connections, as the delete check lists them. */
async function readConnectionsCanDelete(projectId: string, ids: string[]): Promise<CanDelete> {
  const wanted = new Set(ids);
  const drawing = (await readProjectFlows(getDb(), projectId)).filter(({ graph }) => Object.values(graph.edges).some((edge) => wanted.has(edge.connectionId)));
  return buildCanDelete([{ type: 'flow', label: 'Flows', items: drawing.map((row) => ({ id: row.id, label: row.name })) }]);
}

/** Null when the delete may go on: no flow draws the connections, or a cascade carries the plan of the check. */
const refuseInFlows = (request: ApiRequest, check: CanDelete): ApiResponse | null =>
  check.canDelete ? null : isCascade(request) ? checkDeletePlan(check, request.query.get('plan')) : buildBlocked(IN_FLOWS, check);

async function deleteConnections(projectId: string, rows: ConnectionRow[]): Promise<void> {
  await getDb().$transaction(async (tx) => {
    await cutConnectionsFromFlows(tx, projectId, rows.map((row) => row.id));
    for (const row of rows) await recordVersion(tx, { projectId, entityType: 'CONNECTION', entityId: row.id, entityName: row.id, action: 'DELETED', state: null });
    await tx.connection.deleteMany({ where: { project_id: projectId, id: { in: rows.map((row) => row.id) } } });
  });
}

// Revoke everything: every connection from the caller to an endpoint or function of the service.
async function revokeAll(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(bulkConnectionSchema.pick({ from: true, serviceId: true }).strict(), request.body);
  if ('response' in parsed) return parsed.response;
  const { from, serviceId } = parsed.value;
  const db = getDb();
  if (!(await db.service.findFirst({ where: { id: serviceId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_SERVICE_NOT_FOUND');
  const [endpoints, functions] = await Promise.all([
    db.endpoint.findMany({ where: { project_id: project.id, service_id: serviceId }, select: { id: true } }),
    db.serviceFunction.findMany({ where: { project_id: project.id, service_id: serviceId }, select: { id: true } }),
  ]);
  const rows = await db.connection.findMany({
    where: {
      project_id: project.id, from_type: from.type, from_id: from.id,
      OR: [{ to_type: 'endpoint', to_id: { in: endpoints.map((row) => row.id) } }, { to_type: 'function', to_id: { in: functions.map((row) => row.id) } }],
    },
  });
  const refused = refuseInFlows(request, await readConnectionsCanDelete(project.id, rows.map((row) => row.id)));
  if (refused) return refused;
  const views = await readViews(project.id, rows);
  await deleteConnections(project.id, rows);
  return ok({ created: 0, existing: 0, removed: rows.length, connections: views });
}

async function deleteConnection(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const row = await getDb().connection.findFirst({ where: { id, project_id: project.id } });
  if (!row) return notFound(NOT_FOUND);
  const refused = refuseInFlows(request, await readConnectionsCanDelete(project.id, [id]));
  if (refused) return refused;
  await deleteConnections(project.id, [row]);
  return ok({ success: true });
}

async function readServiceDependencies(project: ProjectRow): Promise<ApiResponse> {
  const [rows, labels, flows] = await Promise.all([
    getDb().connection.findMany({ where: { project_id: project.id } }),
    readRefLabels(getDb(), project.id),
    readProjectFlows(getDb(), project.id),
  ]);
  return ok(buildServiceDependencies(rows, labels, flowsByConnection(flows)));
}

/** Answers project/<key>/connections/...: the one graph of the project, which holds all access. */
export async function handleConnections(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listConnections(project, request);
    return method === 'POST' ? createConnection(project, request) : null;
  }
  if (id === 'grant-all') return method === 'POST' ? grantAll(project, request) : null;
  if (id === 'revoke-all') return method === 'POST' ? revokeAll(project, request) : null;
  if (id === 'service-dependencies') return method === 'GET' ? readServiceDependencies(project) : null;
  if (!nested) {
    if (method === 'GET') {
      const row = await getDb().connection.findFirst({ where: { id, project_id: project.id } });
      return row ? ok((await readViews(project.id, [row]))[0]) : notFound(NOT_FOUND);
    }
    return method === 'DELETE' ? deleteConnection(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') {
    return (await getDb().connection.findFirst({ where: { id, project_id: project.id }, select: { id: true } })) ? ok(await readConnectionsCanDelete(project.id, [id])) : notFound(NOT_FOUND);
  }
  return null;
}
