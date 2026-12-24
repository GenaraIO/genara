import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { buildExternalToolSnapshot, buildExternalToolView, type ToolAccessView } from '../../modeling/views';
import type { ExternalTool } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { freeTextSchema } from '../../utils/sanitize-helper';
import { cutElements, readProjectAccess } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildCanDelete, checkDeletePlan, failure, findConnectionGroups, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_EXTERNAL_TOOL_NOT_FOUND';
const NAME_TAKEN = 'ERR_EXTERNAL_TOOL_NAME_TAKEN';
const NAME_INVALID = 'ERR_EXTERNAL_TOOL_NAME_INVALID';
const IN_USE = 'ERR_EXTERNAL_TOOL_IN_USE';

// A workload name: lower-case letter first, then lower-case letters, digits or dashes, 2-63 chars; no dash at the end, no space, no upper case.
const WORKLOAD_NAME = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

const toolName = z.string({ error: NAME_INVALID }).trim().regex(WORKLOAD_NAME, NAME_INVALID);
const toolDescription = freeTextSchema(500).nullable().optional();

const createToolSchema = z.object({ name: toolName, description: toolDescription }).strict();
const updateToolSchema = z.object({ name: toolName.optional(), description: toolDescription }).strict();

const findTool = (projectId: string, id: string) => getDb().externalTool.findFirst({ where: { id, project_id: projectId } });

const compareAccess = (a: ToolAccessView, b: ToolAccessView): number =>
  a.actorType.localeCompare(b.actorType) || a.actorRef.localeCompare(b.actorRef) || (a.endpointKey ?? '').localeCompare(b.endpointKey ?? '');

// What the connections grant on each tool, per tool id.
async function readToolAccess(projectId: string): Promise<Map<string, ToolAccessView[]>> {
  const access = await readProjectAccess(getDb(), projectId);
  const byTool = new Map<string, ToolAccessView[]>();
  for (const entry of access.toolTargets) {
    const view = { actorType: entry.actorType, actorRef: entry.actorRef, ...(entry.actorId ? { actorId: entry.actorId } : {}), endpointKey: entry.endpointKey ?? null, flows: entry.flowIds.map((id) => ({ id, name: access.flowNames[id] ?? id })) };
    byTool.set(entry.toolId, [...(byTool.get(entry.toolId) ?? []), view]);
  }
  for (const list of byTool.values()) list.sort(compareAccess);
  return byTool;
}

async function buildToolResponse(projectId: string, row: ExternalTool) {
  return buildExternalToolView(row, (await readToolAccess(projectId)).get(row.id) ?? []);
}

// A tool is a workload next to the services, so its name is unique across both.
async function findNameClash(projectId: string, name: string, exceptId?: string): Promise<boolean> {
  const db = getDb();
  const [tool, service] = await Promise.all([
    db.externalTool.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }),
    db.service.findFirst({ where: { project_id: projectId, name }, select: { id: true } }),
  ]);
  return Boolean(tool || service);
}

const buildNameTaken = (): ApiResponse => ({ status: 409, body: { statusCode: 409, code: NAME_TAKEN, details: [{ field: 'name', code: NAME_TAKEN }] } });

async function createTool(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createToolSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (await findNameClash(project.id, name)) return buildNameTaken();
  const now = new Date();
  const row = await getDb().$transaction(async (tx) => {
    const tool = await tx.externalTool.create({ data: { id: randomUUID(), project_id: project.id, name, description: description ?? null, created_at: now, updated_at: now } });
    await recordVersion(tx, { projectId: project.id, entityType: 'EXTERNAL_TOOL', entityId: tool.id, entityName: name, action: 'CREATED', state: buildExternalToolSnapshot(tool) });
    return tool;
  });
  return created(buildExternalToolView(row));
}

async function updateTool(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateToolSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (!(await findTool(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return buildNameTaken();
  const row = await getDb().$transaction(async (tx) => {
    const tool = await tx.externalTool.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), updated_at: new Date() },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'EXTERNAL_TOOL', entityId: id, entityName: tool.name, action: 'UPDATED', state: buildExternalToolSnapshot(tool) });
    return tool;
  });
  return ok(await buildToolResponse(project.id, row));
}

/** What still points at a tool: its connections, the flows that draw them, and the plugin installations that run on it. */
export async function readToolCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const [connected, installations] = await Promise.all([
    findConnectionGroups(project.id, [id]),
    getDb().pluginInstallation.findMany({ where: { project_id: project.id }, select: { id: true, plugin_id: true, tool_ids: true } }),
  ]);
  const installed = installations.filter((row) => Array.isArray(row.tool_ids) && row.tool_ids.includes(id));
  return buildCanDelete([
    ...connected,
    { type: 'plugin', label: 'Plugins installed on it', items: installed.map((row) => ({ id: row.id, label: row.plugin_id })) },
  ]);
}

// A plugin installed on the tool always blocks; its connections go along on a cascade with the plan of the check.
async function deleteTool(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const tool = await findTool(project.id, id);
  if (!tool) return notFound(NOT_FOUND);
  const response = await buildToolResponse(project.id, tool);
  const check = await readToolCanDelete(project, id);
  if (!check.canDelete) {
    const flows = check.references.find((group) => group.type === 'flow')?.items.map((item) => item.label).join(', ') ?? '';
    const installed = check.references.some((group) => group.type === 'plugin');
    if (installed || !isCascade(request)) return failure(409, IN_USE, { flows, references: check.references, planHash: check.planHash });
    const refused = checkDeletePlan(check, request.query.get('plan'));
    if (refused) return refused;
  }
  await getDb().$transaction(async (tx) => {
    await cutElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'EXTERNAL_TOOL', entityId: id, entityName: tool.name, action: 'DELETED', state: null });
    await tx.externalTool.delete({ where: { id } });
  });
  return ok(response);
}

/** Answers project/<key>/external-tools/...; who may call a tool is a connection (connections area). */
export async function handleExternalTools(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().externalTool.findMany({ where: { project_id: project.id }, orderBy: { name: 'asc' } });
      const access = await readToolAccess(project.id);
      return ok(rows.map((row) => buildExternalToolView(row, access.get(row.id) ?? [])));
    }
    return method === 'POST' ? createTool(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findTool(project.id, id);
      return row ? ok(await buildToolResponse(project.id, row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateTool(project, id, request);
    return method === 'DELETE' ? deleteTool(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findTool(project.id, id)) ? ok(await readToolCanDelete(project, id)) : notFound(NOT_FOUND);
  return null;
}
