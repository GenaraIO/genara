import { randomUUID } from 'node:crypto';
import { detectInheritanceCycle, resolveKind } from '@genara-io/model';
import { getHistoryDb } from '../../db';
import { recordVersion, toSnapshot, transact, type Snapshot } from '../../history';
import { buildDataTypeView, buildEndpointView, buildServiceView } from '../../modeling/views';
import type { EntityVersion } from '../../../../../services/genara-oss/prisma/history-db/generated/prisma/client';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { HTTP_METHODS } from '../../utils/constants';
import { dropElementsFromPlugins, dropLostFields, planElementJoin } from '../../modeling/plugin-elements';
import { dropServiceFromWorkloads } from './workloads';
import { restoreVersionSchema } from '../../schemas/common';
import { modelingRestorers, readModelingSnapshot } from './history-modeling';
import { conflict, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, findLiveProject, validateBody, type ProjectRow } from './support';

type Tx = Prisma.TransactionClient;
type Restorer = (tx: Tx, project: ProjectRow, id: string, state: Snapshot | null) => Promise<ApiResponse | null>;

const FEED_DEFAULT = 100;
const FEED_MAX = 500;

const ENTITY_LABELS: Record<string, string> = {
  SERVICE: 'service', ENDPOINT: 'endpoint', DATA_TYPE: 'data type', PROJECT: 'project', ENVIRONMENT_VARIABLE: 'environment variable',
  RELATION: 'relation', TABLE: 'table', COLLECTION: 'collection', DATABASE: 'database', EXTERNAL_TOOL: 'external tool', ENUM: 'enum',
  EVENT: 'event', PROCESS: 'process', FUNCTION: 'function', CRON_JOB: 'cron job', WORKFLOW: 'workflow', FLOW: 'flow',
  CONNECTION: 'connection', ACTOR: 'actor', WORKLOAD: 'workload', PLUGIN: 'plugin',
};

const readText = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const readFlag = (value: unknown): boolean => value === true;

function describeAction(row: EntityVersion): string {
  const label = ENTITY_LABELS[row.entity_type] ?? row.entity_type.toLowerCase();
  const name = row.entity_name ?? 'unknown';
  switch (row.action) {
    case 'CREATED': return `Created ${label} "${name}"`;
    case 'UPDATED': return `Updated ${label} "${name}"`;
    case 'DELETED': return `Deleted ${label} "${name}"`;
    case 'REVERTED': return `Reverted ${label} "${name}" to version ${row.reverted_to_version}`;
    default: return `Duplicated ${label} "${name}"`;
  }
}

const buildFeedEntry = (row: EntityVersion) => ({
  id: row.id,
  projectId: row.project_id,
  entityType: row.entity_type,
  entityId: row.entity_id,
  entityName: row.entity_name ?? 'unknown',
  version: row.version,
  action: row.action,
  actorId: row.actor_id,
  personalAccessToken: row.personal_access_token,
  description: describeAction(row),
  diff: row.diff,
  revertedToVersion: row.reverted_to_version,
  correlationId: row.correlation_id,
  createdAt: row.created_at.toISOString(),
});

const buildVersionView = (row: EntityVersion) => ({
  id: row.id,
  projectId: row.project_id,
  entityType: row.entity_type,
  entityId: row.entity_id,
  version: row.version,
  kind: row.kind,
  state: row.state,
  action: row.action,
  actorId: row.actor_id,
  personalAccessToken: row.personal_access_token,
  entityName: row.entity_name,
  revertedToVersion: row.reverted_to_version,
  correlationId: row.correlation_id,
  createdAt: row.created_at.toISOString(),
});

async function readFeed(project: ProjectRow, query: URLSearchParams): Promise<ApiResponse> {
  const limitText = query.get('limit');
  const limit = limitText === null ? FEED_DEFAULT : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > FEED_MAX) return failure(400, 'ERR_HISTORY_FEED_LIMIT_INVALID');
  const rows = await getHistoryDb().entityVersion.findMany({
    where: {
      project_id: project.id,
      ...(query.get('entityType') ? { entity_type: query.get('entityType')! } : {}),
      ...(query.get('entityId') ? { entity_id: query.get('entityId')! } : {}),
      ...(query.get('actorId') ? { actor_id: query.get('actorId')! } : {}),
    },
    orderBy: [{ created_at: 'desc' }, { version: 'desc' }],
    take: limit,
    omit: { state: true },
  });
  return ok(rows.map((row) => buildFeedEntry({ ...row, state: null })));
}

async function readVersions(project: ProjectRow, query: URLSearchParams): Promise<ApiResponse> {
  const entityType = query.get('entityType');
  const entityId = query.get('entityId');
  if (!entityType || !entityId) return failure(400, 'ERR_VALIDATION');
  const rows = await getHistoryDb().entityVersion.findMany({ where: { project_id: project.id, entity_type: entityType, entity_id: entityId }, orderBy: { version: 'desc' } });
  return ok(rows.map(buildVersionView));
}

async function readVersion(project: ProjectRow, query: URLSearchParams): Promise<ApiResponse> {
  const version = Number(query.get('version'));
  const row = await getHistoryDb().entityVersion.findFirst({
    where: { project_id: project.id, entity_type: query.get('entityType') ?? '', entity_id: query.get('entityId') ?? '', version },
  });
  return row ? ok(buildVersionView(row)) : notFound('ERR_HISTORY_VERSION_NOT_FOUND');
}

async function restoreService(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await dropServiceFromWorkloads(tx, project.id, id);
    await dropElementsFromPlugins(tx, project.id, [id]);
    await tx.service.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'service';
  const baseUrl = readText(state.baseUrl);
  if (await tx.service.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return conflict('name', 'ERR_SERVICE_NAME_EXISTS');
  if (baseUrl && (await tx.service.findFirst({ where: { project_id: project.id, base_url: baseUrl, id: { not: id } }, select: { id: true } }))) return conflict('baseUrl', 'ERR_SERVICE_BASE_URL_EXISTS');
  const now = new Date();
  const data = { name, description: readText(state.description), base_url: baseUrl, updated_at: now };
  await tx.service.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

const ENDPOINT_COLUMNS = [
  ['queryParamDatatypeId', 'query_param_datatype_id'],
  ['pathParamDatatypeId', 'path_param_datatype_id'],
  ['bodyDatatypeId', 'body_datatype_id'],
  ['headerDatatypeId', 'header_datatype_id'],
  ['formDatatypeId', 'form_datatype_id'],
] as const;

async function restoreEndpoint(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await tx.endpoint.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const serviceId = readText(state.serviceId) ?? '';
  if (!(await tx.service.findFirst({ where: { id: serviceId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_SERVICE_NOT_FOUND');
  const method = HTTP_METHODS.find((known) => known === state.method) ?? 'GET';
  const path = readText(state.path) ?? '/';
  if (await tx.endpoint.findFirst({ where: { service_id: serviceId, method, path, id: { not: id } }, select: { id: true } })) return conflict('path', 'ERR_CONFLICT', { method, path });
  const responses = (Array.isArray(state.responseDataTypes) ? state.responseDataTypes : []) as Snapshot[];
  const wanted = [...ENDPOINT_COLUMNS.map(([key]) => readText(state[key])), ...responses.filter((row) => !readFlag(row.isPredefinedDataType)).map((row) => readText(row.dataTypeId))].filter((typeId): typeId is string => !!typeId);
  const alive = new Set((await tx.dataType.findMany({ where: { project_id: project.id, id: { in: wanted } }, select: { id: true } })).map((row) => row.id));
  // A type deleted since the snapshot leaves its link out.
  const link = (key: string): string | null => {
    const value = readText(state[key]);
    return value && alive.has(value) ? value : null;
  };
  const now = new Date();
  const data = {
    service_id: serviceId, name: readText(state.name) ?? 'endpoint', method, path, description: readText(state.description),
    query_param_datatype_id: link('queryParamDatatypeId'), path_param_datatype_id: link('pathParamDatatypeId'), body_datatype_id: link('bodyDatatypeId'),
    header_datatype_id: link('headerDatatypeId'), form_datatype_id: link('formDatatypeId'),
    updated_at: now,
  };
  await tx.endpoint.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  await tx.endpointResponseAssociation.deleteMany({ where: { project_id: project.id, endpoint_id: id } });
  // A response without a data type answers without a body and has nothing to lose; a predefined type is always there.
  const kept = responses.filter((row) => !readText(row.dataTypeId) || readFlag(row.isPredefinedDataType) || alive.has(readText(row.dataTypeId)!));
  if (kept.length > 0) {
    await tx.endpointResponseAssociation.createMany({
      data: kept.map((row) => ({
        id: randomUUID(), project_id: project.id, endpoint_id: id, http_status_code: Number(row.httpStatusCode),
        data_type_id: readText(row.dataTypeId) ?? null, is_predefined_data_type: readFlag(row.isPredefinedDataType), is_array: readText(row.dataTypeId) ? readFlag(row.isArray) : false, created_at: now, updated_at: now,
      })),
    });
  }
  return null;
}

async function restoreFields(tx: Tx, project: ProjectRow, parentId: string, fields: Snapshot[]): Promise<void> {
  const names = fields.map((field) => readText(field.name) ?? '');
  await tx.field.deleteMany({ where: { project_id: project.id, parent_data_type_id: parentId, name: { notIn: names } } });
  const ruleSetIds = fields.flatMap((field) => readText(field.ruleSetId) ?? []);
  const liveSets = new Set((await tx.ruleSet.findMany({ where: { project_id: project.id, id: { in: ruleSetIds } }, select: { id: true } })).map((row) => row.id));
  const base = Date.now();
  for (const [index, field] of fields.entries()) {
    const name = readText(field.name) ?? '';
    const ruleSetId = readText(field.ruleSetId);
    const data = {
      data_type_id: readText(field.dataTypeId) ?? '', is_predefined_data_type: readFlag(field.isPredefinedDataType), data_type_plugin: readText(field.dataTypePlugin),
      description: readText(field.description), is_required: readFlag(field.isRequired), is_nullable: readFlag(field.isNullable), is_array: readFlag(field.isArray),
      constraints: field.constraints ? (field.constraints as Prisma.InputJsonValue) : Prisma.DbNull,
      enum_id: readText(field.enumId), enum_values: field.enumValues ? (field.enumValues as Prisma.InputJsonValue) : Prisma.DbNull,
      // A set deleted since the snapshot leaves the field without one.
      rule_set_id: ruleSetId && liveSets.has(ruleSetId) ? ruleSetId : null,
      updated_at: new Date(),
    };
    await tx.field.upsert({
      where: { parent_data_type_id_name: { parent_data_type_id: parentId, name } },
      update: data,
      create: { id: randomUUID(), project_id: project.id, parent_data_type_id: parentId, name, ...data, created_at: new Date(base + index) },
    });
  }
}

// A base deleted since the snapshot is left out, and so is one that now inherits from this type; the rest keep their order.
async function restoreBases(tx: Tx, project: ProjectRow, id: string, baseTypeIds: string[]): Promise<void> {
  const alive = new Set((await tx.dataType.findMany({ where: { project_id: project.id, id: { in: baseTypeIds } }, select: { id: true } })).map((row) => row.id));
  const others = await tx.derivation.findMany({ where: { project_id: project.id, data_type_id: { not: id } }, select: { data_type_id: true, base_data_type_id: true } });
  const bases = new Map<string, string[]>();
  for (const row of others) bases.set(row.data_type_id, [...(bases.get(row.data_type_id) ?? []), row.base_data_type_id]);
  await tx.derivation.deleteMany({ where: { project_id: project.id, data_type_id: id } });
  const kept = baseTypeIds.filter((base) => alive.has(base) && !detectInheritanceCycle(id, [base], (key) => bases.get(key) ?? []));
  const now = new Date();
  if (kept.length > 0) {
    await tx.derivation.createMany({ data: kept.map((base, position) => ({ id: randomUUID(), project_id: project.id, data_type_id: id, base_data_type_id: base, position, created_at: now, updated_at: now })) });
  }
}

async function restoreDataType(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    // No foreign key holds an answer to its type (it may name a predefined one), so the answers go here.
    await tx.endpointResponseAssociation.deleteMany({ where: { project_id: project.id, data_type_id: id } });
    await tx.dataType.deleteMany({ where: { id, project_id: project.id } });
    await dropLostFields(tx, project.id);
    return null;
  }
  const name = readText(state.name) ?? 'data type';
  if (await tx.dataType.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_DATA_TYPE_NAME_EXISTS');
  const now = new Date();
  const data = { name, description: readText(state.description), declaration_style: readText(state.declarationStyle), declaration_style_plugin: readText(state.declarationStylePlugin), updated_at: now };
  await tx.dataType.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  await restoreFields(tx, project, id, (Array.isArray(state.fields) ? state.fields : []) as Snapshot[]);
  await dropLostFields(tx, project.id);
  // A snapshot without bases leaves them as they are.
  if (Array.isArray(state.baseTypeIds)) await restoreBases(tx, project, id, state.baseTypeIds as string[]);
  return null;
}

// What the entity looks like now, as the history keeps it; null when it is gone.
async function readSnapshot(tx: Tx, projectId: string, type: string, id: string): Promise<Snapshot | null> {
  const modeled = await readModelingSnapshot(tx, projectId, type, id);
  if (modeled !== undefined) return modeled;
  if (type === 'SERVICE') {
    const row = await tx.service.findUnique({ where: { id } });
    return row ? toSnapshot(buildServiceView(row)) : null;
  }
  if (type === 'ENDPOINT') {
    const row = await tx.endpoint.findUnique({ where: { id }, include: { endpoint_response_association: true } });
    return row ? toSnapshot(buildEndpointView(row)) : null;
  }
  const row = await tx.dataType.findUnique({ where: { id }, include: { field: true, derivation: true } });
  return row ? toSnapshot(buildDataTypeView(row)) : null;
}

/** The entity types a restore can write back; a module adds its own entry here. */
export const restorers: Record<string, Restorer> = { SERVICE: restoreService, ENDPOINT: restoreEndpoint, DATA_TYPE: restoreDataType, ...modelingRestorers };

const RESTORED_ELEMENTS: Record<string, 'service' | 'event' | 'database' | 'cronJob'> = { SERVICE: 'service', EVENT: 'event', DATABASE: 'database', CRON_JOB: 'cronJob' };

async function restoreVersion(project: ProjectRow, entityType: string, entityId: string, request: ApiRequest): Promise<ApiResponse | null> {
  if (entityType === 'PROJECT') return failure(400, 'ERR_PROJECT_RESTORE_UNSUPPORTED');
  const restorer = restorers[entityType];
  if (!restorer) return null;
  const parsed = validateBody(restoreVersionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const target = parsed.value.version;
  const where = { project_id: project.id, entity_type: entityType, entity_id: entityId };
  const latest = await getHistoryDb().entityVersion.findFirst({ where, orderBy: { version: 'desc' }, select: { version: true } });
  // Restoring the newest version would only append a pointless entry.
  if (latest && latest.version === target) return failure(400, 'ERR_HISTORY_RESTORE_TARGET_IS_CURRENT');
  const row = await getHistoryDb().entityVersion.findFirst({ where: { ...where, version: target } });
  if (!row) return notFound('ERR_HISTORY_VERSION_NOT_FOUND');
  const state = (row.state ?? null) as Snapshot | null;
  const join = await planElementJoin(project.id);
  const refusal = await transact(async (tx) => {
    const before = await readSnapshot(tx, project.id, entityType, entityId);
    const refused = await restorer(tx, project, entityId, state);
    if (refused) return refused;
    const now = await readSnapshot(tx, project.id, entityType, entityId);
    // An element that comes back is a new one to the plugins: its entries went with it.
    const type = RESTORED_ELEMENTS[entityType];
    if (type && now && !before) await join(tx, { type, id: entityId, kind: type === 'database' ? resolveKind(now as Parameters<typeof resolveKind>[0]) : undefined });
    const name = readText(now?.name) ?? readText(state?.name) ?? row.entity_name ?? entityType.toLowerCase();
    recordVersion(tx, { projectId: project.id, entityType, entityId, entityName: name, action: 'REVERTED', state: now, revertedToVersion: target });
    return null;
  });
  if (refusal) return refusal;
  // The entry is written after the commit, so its number is known only now.
  const written = await getHistoryDb().entityVersion.findFirst({ where, orderBy: { version: 'desc' }, select: { version: true } });
  return ok({ entityType, entityId, restoredFromVersion: target, newVersion: written?.version ?? target, state });
}

/** Answers what history-service answers: feed, versions, version and restore; null when no module owns the path. */
export async function handleHistory(request: ApiRequest): Promise<ApiResponse | null> {
  const [first, second, entityType, entityId, action] = request.segments;
  const { method, query } = request;
  if (method === 'POST' && second === 'history' && action === 'restore' && first && entityType && entityId) {
    const project = await findLiveProject(first);
    return project ? restoreVersion(project, entityType, entityId, request) : notFound('ERR_PROJECT_NOT_FOUND');
  }
  if (method !== 'GET' || !['feed', 'versions', 'version'].includes(first ?? '')) return null;
  const project = await findLiveProject(query.get('projectId') ?? '');
  if (!project) return notFound('ERR_PROJECT_NOT_FOUND');
  if (first === 'feed') return readFeed(project, query);
  if (first === 'versions') return readVersions(project, query);
  return readVersion(project, query);
}
