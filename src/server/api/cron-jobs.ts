import { randomUUID } from 'node:crypto';
import { getDb } from '../../../lib/db';
import { recordVersion } from '../../../lib/history';
import { buildCronJobView } from '../../../lib/modeling/views';
import { createCronJobSchema, updateCronJobSchema } from '../../schemas/process';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { cutDrawnElements } from './workflow-support';
import { failure, readDrawnCanDelete, refuseDrawnDelete, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_CRON_JOB_NOT_FOUND';
const NAME_EXISTS = 'ERR_CRON_JOB_NAME_EXISTS';

const findCronJob = (projectId: string, id: string) => getDb().cronJob.findFirst({ where: { id, project_id: projectId } });

const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().cronJob.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

async function createCronJob(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createCronJobSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, schedule, timezone } = parsed.value;
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const now = new Date();
  const row = await getDb().$transaction(async (tx) => {
    const cronJob = await tx.cronJob.create({ data: { id: randomUUID(), project_id: project.id, name, description: description || null, schedule, timezone, created_at: now, updated_at: now } });
    await recordVersion(tx, { projectId: project.id, entityType: 'CRON_JOB', entityId: cronJob.id, entityName: name, action: 'CREATED', state: buildCronJobView(cronJob) });
    return cronJob;
  });
  return created(buildCronJobView(row));
}

async function updateCronJob(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateCronJobSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, schedule, timezone } = parsed.value;
  if (!(await findCronJob(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction(async (tx) => {
    const updated = await tx.cronJob.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(schedule !== undefined ? { schedule } : {}),
        ...(timezone !== undefined ? { timezone } : {}),
        updated_at: new Date(),
      },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'CRON_JOB', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildCronJobView(updated) });
    return updated;
  });
  return ok(buildCronJobView(row));
}

async function deleteCronJob(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const cronJob = await findCronJob(project.id, id);
  if (!cronJob) return notFound(NOT_FOUND);
  const refused = refuseDrawnDelete(request, await readDrawnCanDelete(project.id, id), 'ERR_CRON_JOB_IN_USE');
  if (refused) return refused;
  await getDb().$transaction(async (tx) => {
    await cutDrawnElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'CRON_JOB', entityId: id, entityName: cronJob.name, action: 'DELETED', state: null });
    await tx.cronJob.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Answers project/<key>/cron-jobs/...: the schedules of the project. */
export async function handleCronJobs(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().cronJob.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
      return ok(rows.map(buildCronJobView));
    }
    return method === 'POST' ? createCronJob(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findCronJob(project.id, id);
      return row ? ok(buildCronJobView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateCronJob(project, id, request);
    return method === 'DELETE' ? deleteCronJob(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findCronJob(project.id, id)) ? ok(await readDrawnCanDelete(project.id, id)) : notFound(NOT_FOUND);
  return null;
}
