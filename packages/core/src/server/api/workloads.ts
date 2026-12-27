import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { buildWorkloadView, includeServices } from '../../modeling/views';
import { createWorkloadSchema, updateWorkloadSchema } from '../../schemas/connection';
import type { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_WORKLOAD_NOT_FOUND';
const NAME_EXISTS = 'ERR_WORKLOAD_NAME_EXISTS';

const findWorkload = (projectId: string, id: string) => getDb().workload.findFirst({ where: { id, project_id: projectId }, include: includeServices });

const buildServiceRows = (serviceIds: string[]) => ({ create: [...new Set(serviceIds)].map((id) => ({ service_id: id })) });

/** Null when every service exists and none runs in another workload already: a service is in at most one. */
async function checkServices(projectId: string, serviceIds: string[], exceptId?: string): Promise<ApiResponse | null> {
  const unique = [...new Set(serviceIds)];
  const found = await getDb().service.count({ where: { project_id: projectId, id: { in: unique } } });
  if (found !== unique.length) return notFound('ERR_SERVICE_NOT_FOUND');
  const others = await getDb().workloadService.findMany({
    where: { service_id: { in: unique }, workload: { project_id: projectId, ...(exceptId ? { id: { not: exceptId } } : {}) } },
    select: { service_id: true, workload: { select: { name: true } } },
  });
  const taken = others.map((row) => ({ serviceId: row.service_id, workload: row.workload.name }));
  return taken.length > 0 ? failure(409, 'ERR_WORKLOAD_SERVICE_TAKEN', { taken }) : null;
}

async function createWorkload(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createWorkloadSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, serviceIds } = parsed.value;
  if (await getDb().workload.findFirst({ where: { project_id: project.id, name }, select: { id: true } })) return failure(409, NAME_EXISTS);
  const invalid = await checkServices(project.id, serviceIds);
  if (invalid) return invalid;
  const now = new Date();
  const row = await transact(async (tx) => {
    const workload = await tx.workload.create({ data: { id: randomUUID(), project_id: project.id, name, description: description ?? null, workload_service: buildServiceRows(serviceIds), created_at: now, updated_at: now }, include: includeServices });
    recordVersion(tx, { projectId: project.id, entityType: 'WORKLOAD', entityId: workload.id, entityName: name, action: 'CREATED', state: buildWorkloadView(workload) });
    return workload;
  });
  return created(buildWorkloadView(row));
}

async function updateWorkload(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateWorkloadSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, serviceIds } = parsed.value;
  if (!(await findWorkload(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await getDb().workload.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } }))) return failure(409, NAME_EXISTS);
  if (serviceIds !== undefined) {
    const invalid = await checkServices(project.id, serviceIds, id);
    if (invalid) return invalid;
  }
  const row = await transact(async (tx) => {
    const updated = await tx.workload.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(serviceIds !== undefined ? { workload_service: { deleteMany: {}, ...buildServiceRows(serviceIds) } } : {}),
        updated_at: new Date(),
      },
      include: includeServices,
    });
    recordVersion(tx, { projectId: project.id, entityType: 'WORKLOAD', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildWorkloadView(updated) });
    return updated;
  });
  return ok(buildWorkloadView(row));
}

// Its services then each run as a workload of their own; no connection changes.
async function deleteWorkload(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findWorkload(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  await transact(async (tx) => {
    recordVersion(tx, { projectId: project.id, entityType: 'WORKLOAD', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.workload.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Drops a service that is going from every workload; a workload left without services goes with it. */
export async function dropServiceFromWorkloads(tx: Prisma.TransactionClient, projectId: string, serviceId: string): Promise<void> {
  for (const row of await tx.workload.findMany({ where: { project_id: projectId, workload_service: { some: { service_id: serviceId } } }, include: includeServices })) {
    if (row.workload_service.length === 1) {
      recordVersion(tx, { projectId, entityType: 'WORKLOAD', entityId: row.id, entityName: row.name, action: 'DELETED', state: null });
      await tx.workload.delete({ where: { id: row.id } });
      continue;
    }
    const updated = await tx.workload.update({ where: { id: row.id }, data: { workload_service: { deleteMany: { service_id: serviceId } }, updated_at: new Date() }, include: includeServices });
    recordVersion(tx, { projectId, entityType: 'WORKLOAD', entityId: row.id, entityName: row.name, action: 'UPDATED', state: buildWorkloadView(updated) });
  }
}

/** Answers project/<key>/workloads/...: which services run together as one process. */
export async function handleWorkloads(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return ok((await getDb().workload.findMany({ where: { project_id: project.id }, include: includeServices, orderBy: { name: 'asc' } })).map(buildWorkloadView));
    return method === 'POST' ? createWorkload(project, request) : null;
  }
  if (nested) return null;
  if (method === 'GET') {
    const row = await findWorkload(project.id, id);
    return row ? ok(buildWorkloadView(row)) : notFound(NOT_FOUND);
  }
  if (method === 'PATCH' || method === 'PUT') return updateWorkload(project, id, request);
  return method === 'DELETE' ? deleteWorkload(project, id) : null;
}
