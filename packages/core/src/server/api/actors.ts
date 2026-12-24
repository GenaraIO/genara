import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { BUILT_IN_ACTOR_KINDS, buildActorView } from '../../modeling/views';
import { createActorSchema, updateActorSchema } from '../../schemas/connection';
import { cutElements, ensureBuiltInActors } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, readConnectedCanDelete, refuseConnectedDelete, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_ACTOR_NOT_FOUND';
const NAME_EXISTS = 'ERR_ACTOR_NAME_EXISTS';

const findActor = (projectId: string, id: string) => getDb().actor.findFirst({ where: { id, project_id: projectId } });

// Names are unique in the project, case and surrounding space ignored, as the migration merged them.
async function findNameClash(projectId: string, name: string, exceptId?: string): Promise<boolean> {
  const wanted = name.trim().toLowerCase();
  const rows = await getDb().actor.findMany({ where: { project_id: projectId, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true } });
  return rows.some((row) => row.name.trim().toLowerCase() === wanted);
}

async function listActors(project: ProjectRow): Promise<ApiResponse> {
  await ensureBuiltInActors(getDb(), project.id);
  const rows = await getDb().actor.findMany({ where: { project_id: project.id }, orderBy: [{ created_at: 'asc' }, { name: 'asc' }] });
  return ok(rows.map(buildActorView));
}

// Every actor made here is a role: World and Signed in come with the project.
async function createActor(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createActorSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, role } = parsed.value;
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const now = new Date();
  const row = await getDb().$transaction(async (tx) => {
    const actor = await tx.actor.create({
      data: { id: randomUUID(), project_id: project.id, name, description: description ?? null, identity_kind: 'role', role: role ?? name.trim(), created_at: now, updated_at: now },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'ACTOR', entityId: actor.id, entityName: name, action: 'CREATED', state: buildActorView(actor) });
    return actor;
  });
  return created(buildActorView(row));
}

async function updateActor(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateActorSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, role } = parsed.value;
  const actor = await findActor(project.id, id);
  if (!actor) return notFound(NOT_FOUND);
  if (BUILT_IN_ACTOR_KINDS.includes(actor.identity_kind) && (name !== undefined || role !== undefined)) return failure(409, 'ERR_ACTOR_BUILT_IN');
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  const row = await getDb().$transaction(async (tx) => {
    const updated = await tx.actor.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(role !== undefined ? { role } : {}), updated_at: new Date() },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'ACTOR', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildActorView(updated) });
    return updated;
  });
  return ok(buildActorView(row));
}

async function deleteActor(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const actor = await findActor(project.id, id);
  if (!actor) return notFound(NOT_FOUND);
  if (BUILT_IN_ACTOR_KINDS.includes(actor.identity_kind)) return failure(409, 'ERR_ACTOR_BUILT_IN');
  const refused = refuseConnectedDelete(request, await readConnectedCanDelete(project.id, id), 'ERR_ACTOR_IN_USE');
  if (refused) return refused;
  await getDb().$transaction(async (tx) => {
    await cutElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'ACTOR', entityId: id, entityName: actor.name, action: 'DELETED', state: null });
    await tx.actor.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Answers project/<key>/actors/...: World, Signed in and the roles of the project, the identities that are no workload. */
export async function handleActors(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listActors(project);
    return method === 'POST' ? createActor(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findActor(project.id, id);
      return row ? ok(buildActorView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateActor(project, id, request);
    return method === 'DELETE' ? deleteActor(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findActor(project.id, id)) ? ok(await readConnectedCanDelete(project.id, id)) : notFound(NOT_FOUND);
  return null;
}
