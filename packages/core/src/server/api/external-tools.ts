import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { buildExternalToolSnapshot, buildExternalToolView, type ToolAccessView } from '../../modeling/views';
import type { ExternalTool } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { toolGrantBodySchema } from '../../schemas/external-tool';
import { freeTextSchema } from '../../utils/sanitize-helper';
import { drawArrow, readProjectAccess, withdrawArrow, type ArrowTarget } from './access-control';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildCanDelete, failure, findDrawingWorkflows, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_EXTERNAL_TOOL_NOT_FOUND';
const NAME_TAKEN = 'ERR_EXTERNAL_TOOL_NAME_TAKEN';
const NAME_INVALID = 'ERR_EXTERNAL_TOOL_NAME_INVALID';
const IN_USE = 'ERR_EXTERNAL_TOOL_IN_USE';

// A workload name: lower-case letter first, then lower-case letters, digits or dashes, 2-63 chars; no dash at the end, no space, no upper case.
const WORKLOAD_NAME = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

const toolName = z.string({ error: NAME_INVALID }).trim().regex(WORKLOAD_NAME, NAME_INVALID);
const toolDescription = freeTextSchema(500).nullable().optional();

// An endpoint key a plugin declares: letters, digits, "-" and "_", 1-60 chars, starting with a letter or digit.
const unlinkQuerySchema = z.object({ endpointKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/, 'ERR_VALIDATION').optional() }).strict();

const createToolSchema = z.object({ name: toolName, description: toolDescription }).strict();
const updateToolSchema = z.object({ name: toolName.optional(), description: toolDescription }).strict();

const findTool = (projectId: string, id: string) => getDb().externalTool.findFirst({ where: { id, project_id: projectId } });

const compareAccess = (a: ToolAccessView, b: ToolAccessView): number =>
  a.actorType.localeCompare(b.actorType) || a.actorRef.localeCompare(b.actorRef) || (a.endpointKey ?? '').localeCompare(b.endpointKey ?? '');

// What the workflow arrows grant on each tool, per tool id.
async function readToolAccess(projectId: string): Promise<Map<string, ToolAccessView[]>> {
  const access = await readProjectAccess(getDb(), projectId);
  const byTool = new Map<string, ToolAccessView[]>();
  for (const entry of access.toolTargets) {
    const view = { actorType: entry.actorType, actorRef: entry.actorRef, endpointKey: entry.endpointKey ?? null, workflows: entry.workflowIds.map((id) => ({ id, name: access.workflowNames[id] ?? id })) };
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

// No endpointKey field at all when none is given: an absent key and an undefined one are two different arrows.
const buildTarget = (toolId: string, endpointKey?: string): ArrowTarget => ({ type: 'externalTool', toolId, ...(endpointKey ? { endpointKey } : {}) });

const findService = (projectId: string, id: string) => getDb().service.findFirst({ where: { id, project_id: projectId }, select: { id: true } });

// Draws service -> tool in "Accesses of <service>", from the service's first endpoint or process.
async function linkTool(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(toolGrantBodySchema.strict(), request.body);
  if ('response' in parsed) return parsed.response;
  const { serviceId, endpointKey } = parsed.value;
  if (!(await findTool(project.id, id))) return notFound(NOT_FOUND);
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  const db = getDb();
  const [endpoints, processes] = await Promise.all([db.endpoint.count({ where: { service_id: serviceId } }), db.process.count({ where: { service_id: serviceId } })]);
  if (endpoints + processes === 0) return failure(422, 'ERR_SERVICE_HAS_NO_ENDPOINT');
  const drawn = await db.$transaction((tx) => drawArrow(tx, project.id, { kind: 'service', serviceId }, buildTarget(id, endpointKey)));
  return created(drawn);
}

// An access ends only with its last arrow: when other workflows still draw it, the access stands and they are named.
async function unlinkTool(project: ProjectRow, id: string, serviceId: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(unlinkQuerySchema, Object.fromEntries(request.query));
  if ('response' in parsed) return parsed.response;
  if (!(await findTool(project.id, id))) return notFound(NOT_FOUND);
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  const remaining = await getDb().$transaction((tx) => withdrawArrow(tx, project.id, { kind: 'service', serviceId }, buildTarget(id, parsed.value.endpointKey)));
  return remaining.length > 0 ? failure(409, 'ERR_ACCESS_DRAWN_IN_WORKFLOWS', { workflows: remaining.join(', ') }) : ok();
}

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

/** What still points at a tool: the workflows whose canvas draws it and the plugin installations that run on it. */
export async function readToolCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const [drawing, installations] = await Promise.all([
    findDrawingWorkflows(project.id, [id]),
    getDb().pluginInstallation.findMany({ where: { project_id: project.id }, select: { id: true, plugin_id: true, tool_ids: true } }),
  ]);
  const installed = installations.filter((row) => Array.isArray(row.tool_ids) && row.tool_ids.includes(id));
  return buildCanDelete([
    { type: 'workflow', label: 'Workflows', items: drawing.map((row) => ({ id: row.id, label: row.name })) },
    { type: 'plugin', label: 'Plugins installed on it', items: installed.map((row) => ({ id: row.id, label: row.plugin_id })) },
  ]);
}

async function deleteTool(project: ProjectRow, id: string): Promise<ApiResponse> {
  const tool = await findTool(project.id, id);
  if (!tool) return notFound(NOT_FOUND);
  const response = await buildToolResponse(project.id, tool);
  const check = await readToolCanDelete(project, id);
  if (!check.canDelete) {
    const workflows = check.references.find((group) => group.type === 'workflow')?.items.map((item) => item.label).join(', ') ?? '';
    return failure(409, IN_USE, { workflows, references: check.references, planHash: check.planHash });
  }
  await getDb().$transaction(async (tx) => {
    await recordVersion(tx, { projectId: project.id, entityType: 'EXTERNAL_TOOL', entityId: id, entityName: tool.name, action: 'DELETED', state: null });
    await tx.externalTool.delete({ where: { id } });
  });
  return ok(response);
}

/** Answers project/<key>/external-tools/...; who may call a tool is a workflow arrow, which the links draw and withdraw. */
export async function handleExternalTools(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested, serviceId] = request.segments;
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
    return method === 'DELETE' ? deleteTool(project, id) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findTool(project.id, id)) ? ok(await readToolCanDelete(project, id)) : notFound(NOT_FOUND);
  if (nested === 'links' && !serviceId && method === 'POST') return linkTool(project, id, request);
  if (nested === 'links' && serviceId && method === 'DELETE') return unlinkTool(project, id, serviceId, request);
  return null;
}
