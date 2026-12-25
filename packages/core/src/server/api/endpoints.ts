import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion } from '../../history';
import { isPredefinedType } from '../../modeling/predefined';
import { buildEndpointView } from '../../modeling/views';
import { createEndpointSchema, updateEndpointSchema, type ResponseDataType } from '../../schemas/endpoint';
import { conflict, created, notFound, ok, refused, type ApiRequest, type ApiResponse } from './respond';
import { readFlowViews } from './flows';
import { cutElements } from './graph-support';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, findConnectionGroups, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_ENDPOINT_NOT_FOUND';
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const PARAMETER_FIELDS = ['queryParamDatatypeId', 'pathParamDatatypeId', 'bodyDatatypeId', 'headerDatatypeId', 'formDatatypeId'] as const;

type Payload = {
  name?: string;
  method?: string;
  path?: string;
  description?: string;
  responseBody?: { dataTypeId?: string };
  responseDataTypes?: ResponseDataType[];
  denyAll?: boolean;
} & Partial<Record<(typeof PARAMETER_FIELDS)[number], string | null>>;

const includeResponses = { endpoint_response_association: true } as const;

const findService = (projectId: string, serviceId: string) => getDb().service.findFirst({ where: { id: serviceId, project_id: projectId }, select: { id: true } });
const findEndpoint = (projectId: string, serviceId: string, id: string) =>
  getDb().endpoint.findFirst({ where: { id, project_id: projectId, service_id: serviceId }, include: includeResponses });

// A predefined type is stored in its own spelling, capitals.
const spellPredefined = (response: ResponseDataType): ResponseDataType =>
  response.isPredefinedDataType && response.dataTypeId ? { ...response, dataTypeId: response.dataTypeId.trim().toUpperCase() } : response;

// The list wins over the legacy single response body; undefined keeps what is stored.
const pickResponses = (payload: Payload): ResponseDataType[] | undefined => {
  if (payload.responseDataTypes !== undefined) return payload.responseDataTypes.map(spellPredefined);
  if (payload.responseBody === undefined) return undefined;
  return payload.responseBody.dataTypeId ? [{ dataTypeId: payload.responseBody.dataTypeId, httpStatusCode: 200 }] : [];
};

/** The refusals the UI schema cannot see: a body on a method without one, a status answered twice, a predefined type nobody knows. */
function checkPayload(payload: Payload): ApiResponse | null {
  if (payload.method && !BODY_METHODS.has(payload.method)) {
    for (const field of ['bodyDatatypeId', 'formDatatypeId'] as const) {
      if (payload[field]) return refused(field, 'ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED');
    }
  }
  const responses = pickResponses(payload) ?? [];
  const seen = new Set<number>();
  for (const [index, response] of responses.entries()) {
    if (seen.has(response.httpStatusCode)) return refused(`responseDataTypes.${index}.httpStatusCode`, 'ERR_ENDPOINT_RESPONSE_STATUS_DUPLICATE');
    seen.add(response.httpStatusCode);
    if (response.isPredefinedDataType && response.dataTypeId && !isPredefinedType(response.dataTypeId)) return refused(`responseDataTypes.${index}.dataTypeId`, 'ERR_DATA_TYPE_NOT_FOUND');
  }
  return null;
}

// Every referenced data type must belong to this project; a predefined answer names none of them.
async function assertTypesInProject(projectId: string, payload: Payload): Promise<ApiResponse | null> {
  const wanted = [...new Set([...PARAMETER_FIELDS.map((field) => payload[field]), ...(pickResponses(payload) ?? []).filter((response) => !response.isPredefinedDataType).map((response) => response.dataTypeId)].filter((id): id is string => !!id))];
  if (wanted.length === 0) return null;
  const found = await getDb().dataType.count({ where: { project_id: projectId, id: { in: wanted } } });
  return found === wanted.length ? null : notFound('ERR_DATA_TYPE_NOT_FOUND');
}

const buildResponseRows = (projectId: string, endpointId: string, responses: ResponseDataType[], now: Date) =>
  responses.map((response) => ({
    id: randomUUID(), project_id: projectId, endpoint_id: endpointId, http_status_code: response.httpStatusCode,
    data_type_id: response.dataTypeId ?? null, is_predefined_data_type: response.isPredefinedDataType === true && !!response.dataTypeId, is_array: response.dataTypeId ? (response.isArray ?? false) : false, created_at: now, updated_at: now,
  }));

async function listEndpoints(project: ProjectRow, serviceId: string): Promise<ApiResponse> {
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  const rows = await getDb().endpoint.findMany({ where: { service_id: serviceId }, include: includeResponses, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildEndpointView));
}

async function createEndpoint(project: ProjectRow, serviceId: string, request: ApiRequest): Promise<ApiResponse> {
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  const parsed = validateBody(createEndpointSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const payload: Payload = parsed.value;
  const invalid = checkPayload(payload) ?? (await assertTypesInProject(project.id, payload));
  if (invalid) return invalid;
  const db = getDb();
  const method = payload.method ?? 'GET';
  if (await db.endpoint.findFirst({ where: { service_id: serviceId, method, path: payload.path }, select: { id: true } })) return conflict('path', 'ERR_CONFLICT', { method, path: payload.path });
  const now = new Date();
  const id = randomUUID();
  const row = await db.$transaction(async (tx) => {
    await tx.endpoint.create({
      data: {
        id, project_id: project.id, service_id: serviceId, name: payload.name!, method, path: payload.path!, description: payload.description || null,
        query_param_datatype_id: payload.queryParamDatatypeId || null, path_param_datatype_id: payload.pathParamDatatypeId || null,
        body_datatype_id: payload.bodyDatatypeId || null, header_datatype_id: payload.headerDatatypeId || null, form_datatype_id: payload.formDatatypeId || null,
        deny_all: payload.denyAll ?? false, created_at: now, updated_at: now,
      },
    });
    const responses = pickResponses(payload) ?? [];
    if (responses.length > 0) await tx.endpointResponseAssociation.createMany({ data: buildResponseRows(project.id, id, responses, now) });
    const saved = await tx.endpoint.findUniqueOrThrow({ where: { id }, include: includeResponses });
    await recordVersion(tx, { projectId: project.id, entityType: 'ENDPOINT', entityId: id, entityName: saved.name, action: 'CREATED', state: buildEndpointView(saved) });
    return saved;
  });
  return created(buildEndpointView(row));
}

async function updateEndpoint(project: ProjectRow, serviceId: string, id: string, request: ApiRequest): Promise<ApiResponse> {
  if (!(await findService(project.id, serviceId))) return notFound('ERR_SERVICE_NOT_FOUND');
  const current = await findEndpoint(project.id, serviceId, id);
  if (!current) return notFound(NOT_FOUND);
  const parsed = validateBody(updateEndpointSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const payload: Payload = parsed.value;
  const invalid = checkPayload(payload) ?? (await assertTypesInProject(project.id, payload));
  if (invalid) return invalid;
  const db = getDb();
  const method = payload.method ?? current.method;
  const path = payload.path ?? current.path;
  if (await db.endpoint.findFirst({ where: { service_id: serviceId, method, path, id: { not: id } }, select: { id: true } })) return conflict('path', 'ERR_CONFLICT', { method, path });
  const now = new Date();
  const columns = {
    query_param_datatype_id: payload.queryParamDatatypeId,
    path_param_datatype_id: payload.pathParamDatatypeId,
    body_datatype_id: payload.bodyDatatypeId,
    header_datatype_id: payload.headerDatatypeId,
    form_datatype_id: payload.formDatatypeId,
  };
  const row = await db.$transaction(async (tx) => {
    const responses = pickResponses(payload);
    if (responses !== undefined) {
      await tx.endpointResponseAssociation.deleteMany({ where: { endpoint_id: id } });
      if (responses.length > 0) await tx.endpointResponseAssociation.createMany({ data: buildResponseRows(project.id, id, responses, now) });
    }
    await tx.endpoint.update({
      where: { id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.method !== undefined ? { method } : {}),
        ...(payload.path !== undefined ? { path } : {}),
        ...(payload.description !== undefined ? { description: payload.description || null } : {}),
        ...(payload.denyAll !== undefined ? { deny_all: payload.denyAll } : {}),
        ...Object.fromEntries(Object.entries(columns).filter(([, value]) => value !== undefined).map(([key, value]) => [key, value || null])),
        updated_at: now,
      },
    });
    const saved = await tx.endpoint.findUniqueOrThrow({ where: { id }, include: includeResponses });
    await recordVersion(tx, { projectId: project.id, entityType: 'ENDPOINT', entityId: id, entityName: saved.name, action: 'UPDATED', state: buildEndpointView(saved) });
    return saved;
  });
  return ok(buildEndpointView(row));
}

// Only what draws the endpoint blocks it; the data types it answers with stay and lose just the link.
async function readCanDelete(project: ProjectRow, endpoint: NonNullable<Awaited<ReturnType<typeof findEndpoint>>>): Promise<CanDelete> {
  const connected = await findConnectionGroups(project.id, [endpoint.id]);
  const types = await getDb().dataType.findMany({ where: { project_id: project.id, id: { in: endpoint.endpoint_response_association.flatMap((row) => row.data_type_id ?? []) } }, select: { id: true, name: true } });
  const names = new Map(types.map((type) => [type.id, type.name]));
  return buildCanDelete(
    connected,
    [{ type: 'endpoint-response', label: 'Response data types', items: endpoint.endpoint_response_association.map((row) => ({ id: row.id, label: row.data_type_id ? `${row.http_status_code} ${names.get(row.data_type_id) ?? row.data_type_id}` : `${row.http_status_code} no body` })) }],
  );
}

async function deleteEndpoint(project: ProjectRow, serviceId: string, id: string, request: ApiRequest): Promise<ApiResponse> {
  const endpoint = await findEndpoint(project.id, serviceId, id);
  if (!endpoint) return notFound(NOT_FOUND);
  const check = await readCanDelete(project, endpoint);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_ENDPOINT_IN_USE', check);
    const planError = checkDeletePlan(check, request.query.get('plan'));
    if (planError) return planError;
  }
  await getDb().$transaction(async (tx) => {
    await cutElements(tx, project.id, [id]);
    await recordVersion(tx, { projectId: project.id, entityType: 'ENDPOINT', entityId: id, entityName: endpoint.name, action: 'DELETED', state: null });
    await tx.endpoint.delete({ where: { id } });
  });
  return ok({ success: true });
}

// The flows that show the endpoint, as the flow list reads them.
async function readLineage(project: ProjectRow, id: string): Promise<ApiResponse> {
  return ok(await readFlowViews(project.id, (graph) => Object.values(graph.nodes).some((node) => node.ref.id === id)));
}

/** Answers `services/:serviceId/endpoints/...`; null when the path is one no module answers yet. */
export async function handleEndpoints(request: ApiRequest, project: ProjectRow, serviceId: string): Promise<ApiResponse | null> {
  const [id, action] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listEndpoints(project, serviceId);
    if (method === 'POST') return createEndpoint(project, serviceId, request);
    return null;
  }
  if (!action) {
    if (method === 'GET') {
      const row = (await findService(project.id, serviceId)) ? await findEndpoint(project.id, serviceId, id) : null;
      return row ? ok(buildEndpointView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateEndpoint(project, serviceId, id, request);
    if (method === 'DELETE') return deleteEndpoint(project, serviceId, id, request);
    return null;
  }
  const row = await findEndpoint(project.id, serviceId, id);
  if (!row) return failure(404, NOT_FOUND);
  if (action === 'can-delete' && method === 'GET') return ok(await readCanDelete(project, row));
  if (action === 'lineage' && method === 'GET') return readLineage(project, id);
  return null;
}
