import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { buildEventView } from '../../modeling/views';
import { createEventSchema, updateEventSchema } from '../../schemas/event';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { planElementJoin } from '../../modeling/plugin-elements';
import { cutElements } from './graph-support';
import { failure, readConnectedCanDelete, refuseConnectedDelete, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_EVENT_NOT_FOUND';
const NAME_EXISTS = 'ERR_EVENT_NAME_EXISTS';
const DATA_TYPE_NOT_FOUND = 'ERR_DATA_TYPE_NOT_FOUND';

const findEvent = (projectId: string, id: string) => getDb().event.findFirst({ where: { id, project_id: projectId } });
const findDataType = (projectId: string, id: string) => getDb().dataType.findFirst({ where: { id, project_id: projectId }, select: { id: true } });

const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().event.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

async function createEvent(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createEventSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, payloadDataTypeId } = parsed.value;
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  if (!(await findDataType(project.id, payloadDataTypeId))) return notFound(DATA_TYPE_NOT_FOUND);
  const now = new Date();
  const join = await planElementJoin(project.id);
  const row = await transact(async (tx) => {
    const event = await tx.event.create({
      data: { id: randomUUID(), project_id: project.id, name, description: description || null, payload_data_type_id: payloadDataTypeId, created_at: now, updated_at: now },
    });
    await join(tx, { type: 'event', id: event.id });
    recordVersion(tx, { projectId: project.id, entityType: 'EVENT', entityId: event.id, entityName: name, action: 'CREATED', state: buildEventView(event) });
    return event;
  });
  return created(buildEventView(row));
}

async function updateEvent(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateEventSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, payloadDataTypeId } = parsed.value;
  if (!(await findEvent(project.id, id))) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  if (payloadDataTypeId !== undefined && !(await findDataType(project.id, payloadDataTypeId))) return notFound(DATA_TYPE_NOT_FOUND);
  const row = await transact(async (tx) => {
    const updated = await tx.event.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(payloadDataTypeId !== undefined ? { payload_data_type_id: payloadDataTypeId } : {}),
        updated_at: new Date(),
      },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'EVENT', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildEventView(updated) });
    return updated;
  });
  return ok(buildEventView(row));
}

async function deleteEvent(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const event = await findEvent(project.id, id);
  if (!event) return notFound(NOT_FOUND);
  const refused = refuseConnectedDelete(request, await readConnectedCanDelete(project.id, id), 'ERR_EVENT_IN_USE');
  if (refused) return refused;
  await transact(async (tx) => {
    await cutElements(tx, project.id, [id]);
    recordVersion(tx, { projectId: project.id, entityType: 'EVENT', entityId: id, entityName: event.name, action: 'DELETED', state: null });
    await tx.event.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Answers project/<key>/events/...: what happens, with the data type of its payload. */
export async function handleEvents(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().event.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
      return ok(rows.map(buildEventView));
    }
    return method === 'POST' ? createEvent(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findEvent(project.id, id);
      return row ? ok(buildEventView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateEvent(project, id, request);
    return method === 'DELETE' ? deleteEvent(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findEvent(project.id, id)) ? ok(await readConnectedCanDelete(project.id, id)) : notFound(NOT_FOUND);
  return null;
}
