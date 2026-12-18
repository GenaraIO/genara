import { randomUUID } from 'node:crypto';
import { getDb } from '../../../lib/db';
import { recordVersion } from '../../../lib/history';
import { buildProcessView } from '../../../lib/modeling/views';
import { createProcessSchema, updateProcessSchema } from '../../schemas/process';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { cutDrawnElements } from './workflow-support';
import { failure, readDrawnCanDelete, refuseDrawnDelete, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_PROCESS_NOT_FOUND';
const SERVICE_NOT_FOUND = 'ERR_SERVICE_NOT_FOUND';
const NAME_EXISTS = 'ERR_PROCESS_NAME_EXISTS';

const findProcess = (projectId: string, serviceId: string, id: string) => getDb().process.findFirst({ where: { id, project_id: projectId, service_id: serviceId } });
const findService = (projectId: string, id: string) => getDb().service.findFirst({ where: { id, project_id: projectId }, select: { id: true } });

// A process name is unique in the project, across services.
const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().process.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

/** Every process of the project, each on its service. */
export async function listProjectProcesses(project: ProjectRow): Promise<ApiResponse> {
  const rows = await getDb().process.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildProcessView));
}

async function createProcess(project: ProjectRow, serviceId: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createProcessSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (!(await findService(project.id, serviceId))) return notFound(SERVICE_NOT_FOUND);
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const now = new Date();
  const row = await getDb().$transaction(async (tx) => {
    const process = await tx.process.create({ data: { id: randomUUID(), project_id: project.id, service_id: serviceId, name, description, created_at: now, updated_at: now } });
    await recordVersion(tx, { projectId: project.id, entityType: 'PROCESS', entityId: process.id, entityName: name, action: 'CREATED', state: buildProcessView(process) });
    return process;
  });
  return created(buildProcessView(row));
}

async function updateProcess(project: ProjectRow, serviceId: string, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateProcessSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description } = parsed.value;
  if (!(await findService(project.id, serviceId))) return notFound(SERVICE_NOT_FOUND);
  if (!(await findProcess(project.id, serviceId, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction(async (tx) => {
    const updated = await tx.process.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), updated_at: new Date() },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'PROCESS', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildProcessView(updated) });
    return updated;
  });
  return ok(buildProcessView(row));
}

async function deleteProcess(project: ProjectRow, serviceId: string, id: string, request: ApiRequest): Promise<ApiResponse> {
  const process = await findProcess(project.id, serviceId, id);
  if (!process) return notFound(NOT_FOUND);
  const refused = refuseDrawnDelete(request, await readDrawnCanDelete(project.id, id), 'ERR_PROCESS_IN_USE');
  if (refused) return refused;
  await getDb().$transaction(async (tx) => {
    await cutDrawnElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'PROCESS', entityId: id, entityName: process.name, action: 'DELETED', state: null });
    await tx.process.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Answers services/<id>/processes/...; the project is resolved, the service still has to belong to it. */
export async function handleProcesses(request: ApiRequest, project: ProjectRow, serviceId: string): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      if (!(await findService(project.id, serviceId))) return notFound(SERVICE_NOT_FOUND);
      const rows = await getDb().process.findMany({ where: { service_id: serviceId, project_id: project.id }, orderBy: { created_at: 'asc' } });
      return ok(rows.map(buildProcessView));
    }
    return method === 'POST' ? createProcess(project, serviceId, request) : null;
  }
  if (!(await findService(project.id, serviceId))) return notFound(SERVICE_NOT_FOUND);
  if (!nested) {
    if (method === 'GET') {
      const row = await findProcess(project.id, serviceId, id);
      return row ? ok(buildProcessView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateProcess(project, serviceId, id, request);
    return method === 'DELETE' ? deleteProcess(project, serviceId, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') {
    return (await findProcess(project.id, serviceId, id)) ? ok(await readDrawnCanDelete(project.id, id)) : notFound(NOT_FOUND);
  }
  return null;
}
