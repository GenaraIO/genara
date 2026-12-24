import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { buildFunctionView } from '../../modeling/views';
import { createFunctionSchema, updateFunctionSchema } from '../../schemas/function';
import { cutElements } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, readConnectedCanDelete, refuseConnectedDelete, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_FUNCTION_NOT_FOUND';
const NAME_EXISTS = 'ERR_FUNCTION_NAME_EXISTS';

const findFunction = (projectId: string, id: string) => getDb().serviceFunction.findFirst({ where: { id, project_id: projectId } });
const findService = (projectId: string, id: string) => getDb().service.findFirst({ where: { id, project_id: projectId }, select: { id: true } });

// A function name is unique in the project, across services.
const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().serviceFunction.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

/** Null when every data type named is one of the project's. */
async function checkTypes(projectId: string, ids: (string | null | undefined)[]): Promise<ApiResponse | null> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return null;
  const found = await getDb().dataType.count({ where: { project_id: projectId, id: { in: wanted } } });
  return found === wanted.length ? null : failure(404, 'ERR_FUNCTION_DATA_TYPE_NOT_FOUND');
}

async function listFunctions(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const serviceId = request.query.get('serviceId');
  const rows = await getDb().serviceFunction.findMany({ where: { project_id: project.id, ...(serviceId ? { service_id: serviceId } : {}) }, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildFunctionView));
}

async function createFunction(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createFunctionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, serviceId, inputDataTypeId, outputDataTypeId } = parsed.value;
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  if (await findNameClash(project.id, name)) return failure(409, NAME_EXISTS);
  const invalid = await checkTypes(project.id, [inputDataTypeId, outputDataTypeId]);
  if (invalid) return invalid;
  const now = new Date();
  const row = await getDb().$transaction(async (tx) => {
    const fn = await tx.serviceFunction.create({
      data: {
        id: randomUUID(), project_id: project.id, service_id: serviceId, name, description: description ?? '',
        input_data_type_id: inputDataTypeId ?? null, output_data_type_id: outputDataTypeId ?? null, created_at: now, updated_at: now,
      },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'FUNCTION', entityId: fn.id, entityName: name, action: 'CREATED', state: buildFunctionView(fn) });
    return fn;
  });
  return created(buildFunctionView(row));
}

async function updateFunction(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateFunctionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, serviceId, inputDataTypeId, outputDataTypeId } = parsed.value;
  if (!(await findFunction(project.id, id))) return notFound(NOT_FOUND);
  if (serviceId !== undefined && !(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  if (name !== undefined && (await findNameClash(project.id, name, id))) return failure(409, NAME_EXISTS);
  const invalid = await checkTypes(project.id, [inputDataTypeId, outputDataTypeId]);
  if (invalid) return invalid;
  const row = await getDb().$transaction(async (tx) => {
    const updated = await tx.serviceFunction.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(serviceId !== undefined ? { service_id: serviceId } : {}),
        ...(inputDataTypeId !== undefined ? { input_data_type_id: inputDataTypeId } : {}),
        ...(outputDataTypeId !== undefined ? { output_data_type_id: outputDataTypeId } : {}),
        updated_at: new Date(),
      },
    });
    await recordVersion(tx, { projectId: project.id, entityType: 'FUNCTION', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildFunctionView(updated) });
    return updated;
  });
  return ok(buildFunctionView(row));
}

async function deleteFunction(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const fn = await findFunction(project.id, id);
  if (!fn) return notFound(NOT_FOUND);
  const refused = refuseConnectedDelete(request, await readConnectedCanDelete(project.id, id), 'ERR_FUNCTION_IN_USE');
  if (refused) return refused;
  await getDb().$transaction(async (tx) => {
    await cutElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'FUNCTION', entityId: id, entityName: fn.name, action: 'DELETED', state: null });
    await tx.serviceFunction.delete({ where: { id } });
  });
  return ok({ success: true });
}

/** Answers project/<key>/functions/...: the typed units of work of the services (spec 13.0.0, were processes). */
export async function handleFunctions(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listFunctions(project, request);
    return method === 'POST' ? createFunction(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findFunction(project.id, id);
      return row ? ok(buildFunctionView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateFunction(project, id, request);
    return method === 'DELETE' ? deleteFunction(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findFunction(project.id, id)) ? ok(await readConnectedCanDelete(project.id, id)) : notFound(NOT_FOUND);
  return null;
}
