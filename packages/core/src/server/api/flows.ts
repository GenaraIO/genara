import { randomUUID } from 'node:crypto';
import { layeredLayout, ONE_WAY_TYPES, placeMissingPositions, type ElementRef } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { addConnectionToGraph, buildCanvasState, edgeConnectionId, fromRef, readFlowGraph, toRef, type FlowGraph } from '../../modeling/flow-graph';
import { buildFlowSnapshot, buildFlowView } from '../../modeling/views';
import { createFlowSchema, flowAddSchema, flowCanvasSchema, updateFlowSchema } from '../../schemas/flow';
import type { Prisma } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { readRefLabels, refExists, orientPair, upsertConnection } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_FLOW_NOT_FOUND';
const NAME_EXISTS = 'ERR_FLOW_NAME_EXISTS';

// A refusal thrown inside a transaction rolls it back and leaves as the response.
class Refusal extends Error {
  constructor(readonly response: ApiResponse) {
    super('refused');
  }
}

const findFlow = (projectId: string, id: string) => getDb().flow.findFirst({ where: { id, project_id: projectId } });

const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().flow.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

const readConnectionMap = async (projectId: string) => new Map((await getDb().connection.findMany({ where: { project_id: projectId } })).map((row) => [row.id, row]));

/** The flows of the project as the list reads them, oldest first; with a filter only those whose graph it keeps. */
export async function readFlowViews(projectId: string, keep: (graph: FlowGraph) => boolean = () => true) {
  const [rows, labels, connections] = await Promise.all([
    getDb().flow.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'asc' } }),
    readRefLabels(getDb(), projectId),
    readConnectionMap(projectId),
  ]);
  return rows.filter((row) => keep(readFlowGraph(row))).map((row) => buildFlowView(row, labels, connections));
}

async function readFlowView(projectId: string, id: string) {
  const row = await findFlow(projectId, id);
  if (!row) return null;
  const [labels, connections] = await Promise.all([readRefLabels(getDb(), projectId), readConnectionMap(projectId)]);
  return buildFlowView(row, labels, connections);
}

/** An empty flow and its CREATED entry. */
export async function createFlowRow(tx: Prisma.TransactionClient, projectId: string, name: string, description: string) {
  const now = new Date();
  const row = await tx.flow.create({ data: { id: randomUUID(), project_id: projectId, name, description, nodes: {}, edges: {}, created_at: now, updated_at: now } });
  await recordVersion(tx, { projectId, entityType: 'FLOW', entityId: row.id, entityName: name, action: 'CREATED', state: buildFlowSnapshot(row) });
  return row;
}

/** Writes the graph and one UPDATED entry; with an expected version only while nobody wrote it since, otherwise null. */
export async function writeFlow(tx: Prisma.TransactionClient, projectId: string, flowId: string, graph: FlowGraph, expected?: number) {
  const placed = placeMissingPositions(graph);
  const { count } = await tx.flow.updateMany({
    where: { id: flowId, project_id: projectId, ...(expected === undefined ? {} : { canvas_version: expected }) },
    data: { nodes: placed.nodes as Prisma.InputJsonValue, edges: placed.edges as Prisma.InputJsonValue, canvas_version: { increment: 1 }, updated_at: new Date() },
  });
  if (count === 0) return null;
  const updated = await tx.flow.findUniqueOrThrow({ where: { id: flowId } });
  await recordVersion(tx, { projectId, entityType: 'FLOW', entityId: flowId, entityName: updated.name, action: 'UPDATED', state: buildFlowSnapshot(updated) });
  return updated;
}

/** Draws the connections on the flow, each end merged into the one node of its element where there is one. */
export async function drawOnFlow(tx: Prisma.TransactionClient, projectId: string, flowId: string, connections: { id: string; from: ElementRef; to: ElementRef }[]): Promise<number> {
  const row = await tx.flow.findFirst({ where: { id: flowId, project_id: projectId } });
  if (!row) throw new Refusal(notFound(NOT_FOUND));
  let graph = readFlowGraph(row);
  let added = 0;
  for (const connection of connections) {
    const next = addConnectionToGraph(graph, connection);
    graph = next.graph;
    if (next.added) added += 1;
  }
  if (added > 0) await writeFlow(tx, projectId, flowId, graph);
  return added;
}

/** Runs the work; a refusal thrown inside rolls the transaction back and becomes the response. */
export async function withRefusals(work: () => Promise<ApiResponse>): Promise<ApiResponse> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refusal) return error.response;
    throw error;
  }
}

export const refuse = (response: ApiResponse): never => {
  throw new Refusal(response);
};

async function createFlow(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createFlowSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction((tx) => createFlowRow(tx, project.id, name, description ?? ''));
  return created(await readFlowView(project.id, row.id));
}

// Name and description only: the graph changes through the canvas and the edge routes.
async function updateFlow(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateFlowSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (!(await findFlow(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  await getDb().$transaction(async (tx) => {
    const updated = await tx.flow.update({ where: { id }, data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), updated_at: new Date() } });
    await recordVersion(tx, { projectId: project.id, entityType: 'FLOW', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildFlowSnapshot(updated) });
  });
  return ok(await readFlowView(project.id, id));
}

// Deleting a flow takes no access away: its connections stay.
async function deleteFlow(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findFlow(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  await getDb().$transaction(async (tx) => {
    await recordVersion(tx, { projectId: project.id, entityType: 'FLOW', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.flow.delete({ where: { id } });
  });
  return ok({ success: true });
}

/**
 * Saves the canvas: every node must point at an element of the project, every edge joins an allowed pair in its
 * direction. An edge stands for the connection between its two refs, which is created when it is new.
 */
async function saveCanvas(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(flowCanvasSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { version, nodes, edges } = parsed.value;
  if (!(await findFlow(project.id, id))) return notFound(NOT_FOUND);
  const labels = await readRefLabels(getDb(), project.id);
  const missing = Object.entries(nodes).filter(([, node]) => !refExists(labels, node.ref)).map(([key]) => key);
  if (missing.length > 0) return failure(400, 'ERR_FLOW_NODE_MISSING', { nodes: missing });
  const graph: FlowGraph = { nodes, edges: {} };
  for (const [key, edge] of Object.entries(edges)) {
    const from = nodes[edge.fromNode]?.ref;
    const to = nodes[edge.toNode]?.ref;
    if (!from || !to || orientPair(from, to)?.from !== from) return failure(400, 'ERR_FLOW_EDGE_INVALID', { edge: key });
    graph.edges[key] = { connectionId: edgeConnectionId(graph, edge)!, fromNode: edge.fromNode, toNode: edge.toNode };
  }
  return withRefusals(async () => {
    const result = await getDb().$transaction(async (tx) => {
      let createdConnections = 0;
      for (const edge of Object.values(graph.edges)) {
        const { created: isNew } = await upsertConnection(tx, project.id, graph.nodes[edge.fromNode]!.ref, graph.nodes[edge.toNode]!.ref);
        if (isNew) createdConnections += 1;
      }
      if (!(await writeFlow(tx, project.id, id, graph, version))) refuse(failure(409, 'ERR_FLOW_CHANGED'));
      return createdConnections;
    });
    return ok({ success: true, ...(version === undefined ? {} : { version: version + 1 }), createdConnections: result });
  });
}

// Draws an existing connection, by id or by its two ends; the connection is not created here.
async function addToFlow(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(flowAddSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const body = parsed.value;
  const where = 'connectionId' in body ? { id: body.connectionId } : { from_type: body.from.type, from_id: body.from.id, to_type: body.to.type, to_id: body.to.id };
  let row = await getDb().connection.findFirst({ where: { project_id: project.id, ...where } });
  // A one-way pair given the wrong way round still names the one connection between them; any other pair has its direction.
  if (!row && 'from' in body && (ONE_WAY_TYPES.includes(body.from.type) || ONE_WAY_TYPES.includes(body.to.type))) row = await getDb().connection.findFirst({ where: { project_id: project.id, from_type: body.to.type, from_id: body.to.id, to_type: body.from.type, to_id: body.from.id } });
  if (!row) return notFound('ERR_CONNECTION_NOT_FOUND');
  const connection = row;
  return withRefusals(async () => {
    const added = await getDb().$transaction((tx) => drawOnFlow(tx, project.id, id, [{ id: connection.id, from: fromRef(connection), to: toRef(connection) }]));
    return ok({ added, flow: await readFlowView(project.id, id) });
  });
}

// Takes the connection's edges out of this flow only: no access goes with them.
async function removeFromFlow(project: ProjectRow, id: string, connectionId: string): Promise<ApiResponse> {
  const row = await findFlow(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  const graph = readFlowGraph(row);
  const kept = Object.fromEntries(Object.entries(graph.edges).filter(([, edge]) => edge.connectionId !== connectionId));
  if (Object.keys(kept).length === Object.keys(graph.edges).length) return notFound('ERR_CONNECTION_NOT_FOUND');
  const held = new Set(Object.values(kept).flatMap((edge) => [edge.fromNode, edge.toNode]));
  const nodes = Object.fromEntries(Object.entries(graph.nodes).filter(([key]) => held.has(key)));
  await getDb().$transaction((tx) => writeFlow(tx, project.id, id, { nodes, edges: kept }));
  return ok(await readFlowView(project.id, id));
}

// Places every node anew, caller left of callee.
async function layoutFlow(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findFlow(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  const graph = readFlowGraph(row);
  const positions = layeredLayout(Object.keys(graph.nodes), Object.values(graph.edges).map((edge) => [edge.fromNode, edge.toNode] as const));
  const nodes = Object.fromEntries(Object.entries(graph.nodes).map(([key, node]) => [key, { ...node, position: positions.get(key)! }]));
  await getDb().$transaction((tx) => writeFlow(tx, project.id, id, { nodes, edges: graph.edges }));
  return ok(await readFlowView(project.id, id));
}

async function readPalette(project: ProjectRow): Promise<ApiResponse> {
  const labels = await readRefLabels(getDb(), project.id);
  const entries = (type: string) =>
    [...labels.refs.entries()].filter(([key]) => key.startsWith(`${type}:`)).map(([key, labelled]) => ({ id: key.slice(type.length + 1), ...labelled }));
  return ok({
    endpoints: entries('endpoint'), functions: entries('function'), events: entries('event'), cronJobs: entries('cronJob'),
    databases: entries('database'), tools: entries('externalTool'), actors: entries('actor'),
    services: [...labels.services.entries()].map(([serviceId, name]) => ({ id: serviceId, name })),
  });
}

/** Answers project/<key>/flows/...: the readable views of the project and what they draw. */
export async function handleFlows(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested, connectionId] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return ok(await readFlowViews(project.id));
    return method === 'POST' ? createFlow(project, request) : null;
  }
  if (id === 'palette') return method === 'GET' ? readPalette(project) : null;
  if (!nested) {
    if (method === 'GET') {
      const view = await readFlowView(project.id, id);
      return view ? ok(view) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateFlow(project, id, request);
    return method === 'DELETE' ? deleteFlow(project, id) : null;
  }
  if (nested === 'canvas') {
    if (method === 'GET') {
      const row = await findFlow(project.id, id);
      return row ? ok({ ...readFlowGraph(row), version: row.canvas_version }) : notFound(NOT_FOUND);
    }
    return method === 'PUT' ? saveCanvas(project, id, request) : null;
  }
  if (nested === 'state' && method === 'GET') {
    const row = await findFlow(project.id, id);
    return row ? ok({ state: buildCanvasState(readFlowGraph(row)) }) : notFound(NOT_FOUND);
  }
  if (nested === 'connections') {
    if (!connectionId && method === 'POST') return addToFlow(project, id, request);
    if (connectionId && method === 'DELETE') return removeFromFlow(project, id, connectionId);
    return null;
  }
  if (nested === 'layout' && method === 'POST') return layoutFlow(project, id);
  return null;
}
