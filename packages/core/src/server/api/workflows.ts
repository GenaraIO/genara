import { placeMissingPositions } from '@genara-io/model';
import { z } from 'zod';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { buildWorkflowSnapshot, buildWorkflowView } from '../../modeling/views';
import { buildCanvasState, buildPalette, buildServiceDependencies, hasForeignProcessArrow, readGraph } from '../../modeling/workflow-graph';
import { createWorkflowSchema, updateWorkflowSchema } from '../../schemas/workflow';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';
import { createWorkflowRow, readProjectGraphs, readWorkflowLabels, writeCanvas } from './workflow-support';

const NOT_FOUND = 'ERR_WORKFLOW_NOT_FOUND';
const NAME_EXISTS = 'ERR_WORKFLOW_NAME_EXISTS';
const STATE_INVALID = 'ERR_WORKFLOW_STATE_INVALID';

const entriesSchema = z.record(z.string().min(1).max(100), z.record(z.string(), z.unknown()), STATE_INVALID);

// The version is the one the canvas was read at; without it the save replaces whatever is stored.
const canvasSchema = z.object({ elements: entriesSchema, connectors: entriesSchema, version: z.number().int().min(0, STATE_INVALID).optional() }).strict();

const findWorkflow = (projectId: string, id: string) => getDb().workflow.findFirst({ where: { id, project_id: projectId } });

const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().workflow.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

async function listWorkflows(project: ProjectRow): Promise<ApiResponse> {
  const [rows, labels] = await Promise.all([getDb().workflow.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } }), readWorkflowLabels(getDb(), project.id)]);
  return ok(rows.map((row) => buildWorkflowView(row, labels)));
}

async function getWorkflow(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findWorkflow(project.id, id);
  return row ? ok(buildWorkflowView(row, await readWorkflowLabels(getDb(), project.id))) : notFound(NOT_FOUND);
}

async function createWorkflow(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createWorkflowSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction((tx) => createWorkflowRow(tx, project.id, name, description ?? ''));
  return created(buildWorkflowView(row, await readWorkflowLabels(getDb(), project.id)));
}

// Name and description only: the canvas changes through the canvas route, never here.
async function updateWorkflow(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateWorkflowSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (!(await findWorkflow(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction(async (tx) => {
    const updated = await tx.workflow.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), updated_at: new Date() },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'WORKFLOW', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildWorkflowSnapshot(updated) });
    return updated;
  });
  return ok(buildWorkflowView(row, await readWorkflowLabels(getDb(), project.id)));
}

async function deleteWorkflow(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findWorkflow(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  await getDb().$transaction(async (tx) => {
    await recordVersion(tx, { projectId: project.id, entityType: 'WORKFLOW', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.workflow.delete({ where: { id } });
  });
  return ok({ success: true });
}

async function readCanvas(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findWorkflow(project.id, id);
  return row ? ok({ ...readGraph(row), version: row.canvas_version }) : notFound(NOT_FOUND);
}

// The saved canvas as the editor's document.
async function readState(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findWorkflow(project.id, id);
  return row ? ok({ state: buildCanvasState(readGraph(row)) }) : notFound(NOT_FOUND);
}

async function saveCanvas(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(canvasSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { version, ...given } = parsed.value;
  // An element saved without a position gets one, so a canvas from the command line needs no coordinates.
  const graph = placeMissingPositions(given);
  if (!(await findWorkflow(project.id, id))) return notFound(NOT_FOUND);
  if (hasForeignProcessArrow(graph, await readWorkflowLabels(getDb(), project.id))) return failure(400, 'ERR_WORKFLOW_ARROW_INTO_FOREIGN_PROCESS');
  const written = await getDb().$transaction((tx) => writeCanvas(tx, project.id, id, graph, version));
  if (!written) return failure(409, 'ERR_WORKFLOW_CHANGED');
  return ok(version === undefined ? { success: true } : { success: true, version: version + 1 });
}

async function readServiceDependencies(project: ProjectRow): Promise<ApiResponse> {
  const [graphs, labels] = await Promise.all([readProjectGraphs(getDb(), project.id), readWorkflowLabels(getDb(), project.id)]);
  return ok(buildServiceDependencies(graphs, labels));
}

/** Answers project/<key>/workflows/...: the canvases of the project and what they draw. */
export async function handleWorkflows(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listWorkflows(project);
    return method === 'POST' ? createWorkflow(project, request) : null;
  }
  if (id === 'palette') return method === 'GET' ? ok(buildPalette(await readWorkflowLabels(getDb(), project.id))) : null;
  if (id === 'service-dependencies') return method === 'GET' ? readServiceDependencies(project) : null;
  if (!nested) {
    if (method === 'GET') return getWorkflow(project, id);
    if (method === 'PATCH' || method === 'PUT') return updateWorkflow(project, id, request);
    return method === 'DELETE' ? deleteWorkflow(project, id) : null;
  }
  if (nested === 'canvas') {
    if (method === 'GET') return readCanvas(project, id);
    return method === 'PUT' ? saveCanvas(project, id, request) : null;
  }
  if (nested === 'state' && method === 'GET') return readState(project, id);
  return null;
}
