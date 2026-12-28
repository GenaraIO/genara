import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { buildEndpointView, buildServiceView } from '../../modeling/views';
import { createServiceSchema, updateServiceSchema } from '../../schemas/service';
import { handleEndpoints } from './endpoints';
import { conflict, created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import {
  buildBlocked,
  buildCanDelete,
  checkDeletePlan,
  findConnectionGroups,
  isCascade,
  pickCopyName,
  validateBody,
  type CanDelete,
  type ProjectRow,
} from './support';
import { cutElements } from './graph-support';
import { copyElementPlugins, dropElementsFromPlugins, planElementJoin } from '../../modeling/plugin-elements';
import { dropServiceFromWorkloads } from './workloads';

const NOT_FOUND = 'ERR_SERVICE_NOT_FOUND';
const NAME_MAX = 100;
const BASE_URL_MAX = 200;
const FUNCTION_NAME_MAX = 100;

const findService = (projectId: string, id: string) => getDb().service.findFirst({ where: { id, project_id: projectId } });

async function listServices(project: ProjectRow): Promise<ApiResponse> {
  const rows = await getDb().service.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildServiceView));
}

// A set base URL is unique in the project; any number of services may leave it empty.
async function findBaseUrlClash(projectId: string, baseUrl: string | null | undefined, exceptId?: string) {
  if (!baseUrl) return null;
  return getDb().service.findFirst({ where: { project_id: projectId, base_url: baseUrl, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
}

async function createService(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createServiceSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, baseUrl } = parsed.value;
  const db = getDb();
  if (await db.service.findFirst({ where: { project_id: project.id, name }, select: { id: true } })) return conflict('name', 'ERR_SERVICE_NAME_EXISTS');
  if (await findBaseUrlClash(project.id, baseUrl)) return conflict('baseUrl', 'ERR_SERVICE_BASE_URL_EXISTS');
  const now = new Date();
  const join = await planElementJoin(project.id);
  const row = await transact(async (tx) => {
    const service = await tx.service.create({
      data: { id: randomUUID(), project_id: project.id, name, description: description || null, base_url: baseUrl || null, created_at: now, updated_at: now },
    });
    // A new service inherits every variable flagged for future services.
    const variables = await tx.environmentVariables.findMany({ where: { project_id: project.id, applies_to_future_services: true }, select: { id: true } });
    if (variables.length > 0) {
      await tx.variableServiceAssociation.createMany({
        data: variables.map((variable) => ({ id: randomUUID(), project_id: project.id, service_id: service.id, variable_id: variable.id, created_at: now, updated_at: now })),
      });
    }
    await join(tx, { type: 'service', id: service.id });
    recordVersion(tx, { projectId: project.id, entityType: 'SERVICE', entityId: service.id, entityName: name, action: 'CREATED', state: buildServiceView(service) });
    return service;
  });
  return created(buildServiceView(row));
}

async function updateService(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateServiceSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, baseUrl } = parsed.value;
  const db = getDb();
  const current = await findService(project.id, id);
  if (!current) return notFound(NOT_FOUND);
  if (name !== undefined && (await db.service.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } }))) return conflict('name', 'ERR_SERVICE_NAME_EXISTS');
  if (await findBaseUrlClash(project.id, baseUrl, id)) return conflict('baseUrl', 'ERR_SERVICE_BASE_URL_EXISTS');
  const row = await transact(async (tx) => {
    const updated = await tx.service.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(baseUrl !== undefined ? { base_url: baseUrl || null } : {}),
        updated_at: new Date(),
      },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'SERVICE', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildServiceView(updated) });
    return updated;
  });
  return ok(buildServiceView(row));
}

// What goes with a service; the calls it makes are no reference to it, so they never block.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const db = getDb();
  const [endpoints, functions, links] = await Promise.all([
    db.endpoint.findMany({ where: { service_id: id }, select: { id: true, name: true, method: true, path: true } }),
    db.serviceFunction.findMany({ where: { service_id: id }, select: { id: true, name: true } }),
    db.variableServiceAssociation.findMany({ where: { service_id: id }, select: { id: true, environment_variables: { select: { key: true } } } }),
  ]);
  const connected = await findConnectionGroups(project.id, [...endpoints.map((endpoint) => endpoint.id), ...functions.map((fn) => fn.id)]);
  return buildCanDelete([
    { type: 'endpoint', label: 'Endpoints', items: endpoints.map((row) => ({ id: row.id, label: `${row.method} ${row.path} (${row.name})` })) },
    { type: 'function', label: 'Functions', items: functions.map((row) => ({ id: row.id, label: row.name })) },
    { type: 'variable-association', label: 'Variable associations', items: links.map((row) => ({ id: row.id, label: row.environment_variables.key })) },
    ...connected,
  ]);
}

async function deleteService(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const db = getDb();
  const service = await findService(project.id, id);
  if (!service) return notFound(NOT_FOUND);
  const check = await readCanDelete(project, id);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_SERVICE_IN_USE', check);
    const refused = checkDeletePlan(check, request.query.get('plan'));
    if (refused) return refused;
  }
  await transact(async (tx) => {
    const endpoints = await tx.endpoint.findMany({ where: { service_id: id }, select: { id: true, name: true } });
    const functions = await tx.serviceFunction.findMany({ where: { service_id: id }, select: { id: true, name: true } });
    await cutElements(tx, project.id, [...endpoints.map((endpoint) => endpoint.id), ...functions.map((fn) => fn.id)]);
    await dropServiceFromWorkloads(tx, project.id, id);
    await dropElementsFromPlugins(tx, project.id, [id]);
    for (const endpoint of endpoints) {
      recordVersion(tx, { projectId: project.id, entityType: 'ENDPOINT', entityId: endpoint.id, entityName: endpoint.name, action: 'DELETED', state: null });
    }
    for (const fn of functions) {
      recordVersion(tx, { projectId: project.id, entityType: 'FUNCTION', entityId: fn.id, entityName: fn.name, action: 'DELETED', state: null });
    }
    recordVersion(tx, { projectId: project.id, entityType: 'SERVICE', entityId: id, entityName: service.name, action: 'DELETED', state: null });
    await tx.service.delete({ where: { id } });
  });
  return ok({ success: true });
}

// A copy with endpoints, functions and variable links; connections and flows name the original by id and stay with it.
async function duplicateService(project: ProjectRow, id: string): Promise<ApiResponse> {
  const db = getDb();
  const source = await db.service.findFirst({
    where: { id, project_id: project.id },
    include: { endpoint: { include: { endpoint_response_association: true } }, service_function: true, variable_service_association: true },
  });
  if (!source) return notFound(NOT_FOUND);
  const [services, tools, functions] = await Promise.all([
    db.service.findMany({ where: { project_id: project.id }, select: { name: true, base_url: true } }),
    db.externalTool.findMany({ where: { project_id: project.id }, select: { name: true } }),
    db.serviceFunction.findMany({ where: { project_id: project.id }, select: { name: true } }),
  ]);
  const name = pickCopyName(source.name, new Set([...services, ...tools].map((row) => row.name)), NAME_MAX);
  const takenUrls = new Set(services.flatMap((row) => (row.base_url ? [row.base_url] : [])));
  const baseUrl = source.base_url ? pickCopyName(source.base_url, takenUrls, BASE_URL_MAX) : null;
  const functionNames = new Set(functions.map((row) => row.name));
  const now = new Date();
  const copy = await transact(async (tx) => {
    const made = await tx.service.create({
      data: { id: randomUUID(), project_id: project.id, name, description: source.description, base_url: baseUrl, created_at: now, updated_at: now },
    });
    await copyElementPlugins(tx, project.id, id, made.id);
    recordVersion(tx, { projectId: project.id, entityType: 'SERVICE', entityId: made.id, entityName: name, action: 'DUPLICATED', state: buildServiceView(made) });
    for (const endpoint of source.endpoint) {
      const endpointId = randomUUID();
      await tx.endpoint.create({
        data: {
          id: endpointId, project_id: project.id, service_id: made.id, name: endpoint.name, method: endpoint.method, path: endpoint.path,
          description: endpoint.description, query_param_datatype_id: endpoint.query_param_datatype_id, path_param_datatype_id: endpoint.path_param_datatype_id,
          body_datatype_id: endpoint.body_datatype_id, header_datatype_id: endpoint.header_datatype_id, form_datatype_id: endpoint.form_datatype_id,
          created_at: now, updated_at: now,
        },
      });
      if (endpoint.endpoint_response_association.length > 0) {
        await tx.endpointResponseAssociation.createMany({
          data: endpoint.endpoint_response_association.map((response) => ({
            id: randomUUID(), project_id: project.id, endpoint_id: endpointId, http_status_code: response.http_status_code,
            data_type_id: response.data_type_id, is_predefined_data_type: response.is_predefined_data_type, is_array: response.is_array, created_at: now, updated_at: now,
          })),
        });
      }
      const saved = await tx.endpoint.findUniqueOrThrow({ where: { id: endpointId }, include: { endpoint_response_association: true } });
      recordVersion(tx, { projectId: project.id, entityType: 'ENDPOINT', entityId: endpointId, entityName: endpoint.name, action: 'CREATED', state: buildEndpointView(saved) });
    }
    for (const fn of source.service_function) {
      const functionName = pickCopyName(fn.name, functionNames, FUNCTION_NAME_MAX);
      functionNames.add(functionName);
      await tx.serviceFunction.create({
        data: {
          id: randomUUID(), project_id: project.id, service_id: made.id, name: functionName, description: fn.description,
          input_data_type_id: fn.input_data_type_id, output_data_type_id: fn.output_data_type_id, created_at: now, updated_at: now,
        },
      });
    }
    if (source.variable_service_association.length > 0) {
      await tx.variableServiceAssociation.createMany({
        data: source.variable_service_association.map((link) => ({
          id: randomUUID(), project_id: project.id, service_id: made.id, variable_id: link.variable_id, override_value: link.override_value, created_at: now, updated_at: now,
        })),
      });
    }
    return made;
  });
  return created(buildServiceView(copy));
}

/** Answers the service routes of the project service; null when the path is one no module answers yet. */
export async function handleServices(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested, ...rest] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listServices(project);
    if (method === 'POST') return createService(project, request);
    return null;
  }
  if (nested === 'endpoints') return handleEndpoints({ ...request, segments: rest }, project, id);
  if (!nested) {
    if (method === 'GET') {
      const row = await findService(project.id, id);
      return row ? ok(buildServiceView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateService(project, id, request);
    if (method === 'DELETE') return deleteService(project, id, request);
    return null;
  }
  if (nested === 'can-delete' && method === 'GET') {
    return (await findService(project.id, id)) ? ok(await readCanDelete(project, id)) : notFound(NOT_FOUND);
  }
  if (nested === 'duplicate' && method === 'POST') return duplicateService(project, id);
  return null;
}
