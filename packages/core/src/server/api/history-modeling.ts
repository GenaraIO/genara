import { placeMissingPositions, type CollectionField, type EnumDefinition, type Table } from '@genara-io/model';
import { toSnapshot, type Snapshot } from '../../history';
import { hasCollectionReference, hasTableReference } from '../../modeling/collections';
import { findEnumUsages, type EnumShape } from '../../modeling/enum-usages';
import { databaseKinds, documentValidations, enumKinds } from '../../modeling/enum-values';
import { dropElementsFromPlugins } from '../../modeling/plugin-elements';
import {
  buildActorView, buildCollectionView, buildCronJobView, buildDatabaseSnapshot, buildEnumView, buildEventView, buildFunctionView, buildTableView, buildWorkloadView,
} from '../../modeling/views';
import { buildExternalToolSnapshot, buildRuleSetSnapshot, includeServices, includeSuggestions } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { readToolCanDelete } from './external-tools';
import { buildSuggestionRows, releaseRuleSetFollowers } from './rule-sets';
import { checkCollectionShape } from './collections';
import { checkEnumShape, checkEnumUsagesHold } from './enums';
import { notFound, type ApiResponse } from './respond';
import { failure, type ProjectRow } from './support';
import { readFlowGraph, readRef } from '../../modeling/flow-graph';
import { buildFlowSnapshot, BUILT_IN_ACTOR_KINDS } from '../../modeling/views';
import { connectionSnapshot, cutConnectionsFromFlows, cutElements, readRefLabels, refExists, orientPair } from './graph-support';
import { checkTableShape } from './tables';

type Tx = Prisma.TransactionClient;
type Restorer = (tx: Tx, project: ProjectRow, id: string, state: Snapshot | null) => Promise<ApiResponse | null>;

const readText = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const readList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const readJson = (value: unknown, fallback: Prisma.InputJsonValue): Prisma.InputJsonValue => (value === undefined || value === null ? fallback : (value as Prisma.InputJsonValue));

// A process of an older version restores as the function it became: same id, no types.
async function restoreFunction(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await cutElements(tx, project.id, [id]);
    await tx.serviceFunction.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const serviceId = readText(state.serviceId) ?? '';
  const name = readText(state.name) ?? 'function';
  if (!(await tx.service.findFirst({ where: { id: serviceId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_SERVICE_NOT_FOUND');
  if (await tx.serviceFunction.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_FUNCTION_NAME_EXISTS');
  // A type deleted since is left out rather than pointing nowhere.
  const liveType = async (value: unknown) => {
    const typeId = readText(value);
    return typeId && (await tx.dataType.findFirst({ where: { id: typeId, project_id: project.id }, select: { id: true } })) ? typeId : null;
  };
  const now = new Date();
  const data = {
    service_id: serviceId, name, description: readText(state.description) ?? '',
    input_data_type_id: await liveType(state.inputDataTypeId), output_data_type_id: await liveType(state.outputDataTypeId), updated_at: now,
  };
  await tx.serviceFunction.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

// Both ends must still be elements of the project: a restore never brings access back onto a foreign or deleted id.
async function restoreConnection(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await cutConnectionsFromFlows(tx, project.id, [id]);
    await tx.connection.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const from = readRef(state.from);
  const to = readRef(state.to);
  const labels = await readRefLabels(tx, project.id);
  if (!from || !to || !refExists(labels, from) || !refExists(labels, to)) return failure(404, 'ERR_CONNECTION_END_NOT_FOUND');
  if (orientPair(from, to)?.from !== from) return failure(422, 'ERR_CONNECTION_PAIR_NOT_ALLOWED');
  const now = new Date();
  const data = {
    from_type: from.type, from_id: from.id, from_endpoint_key: from.endpointKey ?? null, to_type: to.type, to_id: to.id, to_endpoint_key: to.endpointKey ?? null,
    access: to.type === 'database' && state.access === 'read' ? 'read' : null, updated_at: now,
  };
  await tx.connection.upsert({ where: { project_id_id: { project_id: project.id, id } }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreActor(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  const current = await tx.actor.findFirst({ where: { id, project_id: project.id } });
  if (current && BUILT_IN_ACTOR_KINDS.includes(current.identity)) return failure(409, 'ERR_ACTOR_BUILT_IN');
  if (state === null) {
    await cutElements(tx, project.id, [id]);
    await tx.actor.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'actor';
  const others = await tx.actor.findMany({ where: { project_id: project.id, id: { not: id } }, select: { name: true } });
  if (others.some((other) => other.name.trim().toLowerCase() === name.trim().toLowerCase())) return failure(409, 'ERR_ACTOR_NAME_EXISTS');
  const identity = (state.identity ?? {}) as { role?: unknown };
  const now = new Date();
  const data = { name, description: readText(state.description), identity: 'role', role: readText(identity.role) ?? name.trim(), updated_at: now };
  await tx.actor.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

// Only services that exist and run in no other workload come back.
async function restoreWorkload(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await tx.workload.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'workload';
  if (await tx.workload.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_WORKLOAD_NAME_EXISTS');
  const wanted = readList(state.serviceIds).filter((value): value is string => typeof value === 'string');
  const live = new Set((await tx.service.findMany({ where: { project_id: project.id, id: { in: wanted } }, select: { id: true } })).map((row) => row.id));
  const taken = new Set((await tx.workloadService.findMany({ where: { service_id: { in: wanted }, workload_id: { not: id } }, select: { service_id: true } })).map((row) => row.service_id));
  const serviceIds = [...new Set(wanted)].filter((serviceId) => live.has(serviceId) && !taken.has(serviceId));
  if (serviceIds.length === 0) return failure(409, 'ERR_WORKLOAD_SERVICES_REQUIRED');
  const now = new Date();
  const data = { name, description: readText(state.description), updated_at: now };
  const services = { create: serviceIds.map((serviceId) => ({ service_id: serviceId })) };
  await tx.workload.upsert({
    where: { id },
    update: { ...data, workload_service: { deleteMany: {}, ...services } },
    create: { id, project_id: project.id, ...data, workload_service: services, created_at: now },
  });
  return null;
}

async function restoreCronJob(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await dropElementsFromPlugins(tx, project.id, [id]);
    await tx.cronJob.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'job';
  if (await tx.cronJob.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_CRON_JOB_NAME_EXISTS');
  const now = new Date();
  const data = { name, description: readText(state.description), schedule: readText(state.schedule) ?? '0 0 * * *', timezone: readText(state.timezone) ?? 'UTC', updated_at: now };
  await tx.cronJob.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreEvent(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await dropElementsFromPlugins(tx, project.id, [id]);
    await tx.event.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'event';
  const payloadId = readText(state.payloadDataTypeId) ?? '';
  if (!(await tx.dataType.findFirst({ where: { id: payloadId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATA_TYPE_NOT_FOUND');
  if (await tx.event.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_EVENT_NAME_EXISTS');
  const now = new Date();
  const data = { name, description: readText(state.description), payload_data_type_id: payloadId, updated_at: now };
  await tx.event.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreEnum(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    const usages = await findEnumUsages(tx, project.id, id);
    if (usages.length > 0) return failure(409, 'ERR_ENUM_IN_USE', { usages: usages.map((usage) => usage.label).join(', ') });
    await tx.enumDefinition.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const shape: EnumShape = { name: readText(state.name) ?? 'enum', kind: state.kind === 'number' ? 'number' : 'string', members: readList(state.members) as EnumDefinition['members'] };
  const refused = (await checkEnumShape(tx, project.id, shape, id)) ?? (await checkEnumUsagesHold(tx, project.id, id, shape));
  if (refused) return refused;
  const now = new Date();
  const data = { name: shape.name, description: readText(state.description), kind: enumKinds.toMember(shape.kind), members: shape.members as Prisma.InputJsonValue, updated_at: now };
  await tx.enumDefinition.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreDatabase(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    const [tables, collections] = await Promise.all([tx.databaseTable.count({ where: { database_id: id } }), tx.databaseCollection.count({ where: { database_id: id } })]);
    if (tables + collections > 0) return failure(409, 'ERR_DATABASE_IN_USE');
    await dropElementsFromPlugins(tx, project.id, [id]);
    await tx.database.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'database';
  if (await tx.database.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_DATABASE_NAME_TAKEN');
  const now = new Date();
  const data = {
    name, description: readText(state.description), kind: databaseKinds.findMember(state.kind) ?? 'Relational', engine: readText(state.engine) ?? 'postgresql',
    validation: documentValidations.findMember(state.validation) ?? null, updated_at: now,
  };
  await tx.database.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreTable(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    const others = await tx.databaseTable.findMany({ where: { project_id: project.id, id: { not: id } }, select: { foreign_keys: true } });
    if (others.some((other) => hasTableReference(other.foreign_keys as Table['foreignKeys'], new Set([id])))) return failure(409, 'ERR_TABLE_REFERENCED');
    await tx.databaseTable.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const databaseId = readText(state.databaseId) ?? '';
  if (!(await tx.database.findFirst({ where: { id: databaseId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATABASE_NOT_FOUND');
  const shape = {
    databaseId, name: readText(state.name) ?? 'table', columns: readList(state.columns) as Table['columns'],
    foreignKeys: readList(state.foreignKeys) as Table['foreignKeys'], indexes: readList(state.indexes) as NonNullable<Table['indexes']>,
  };
  const refused = await checkTableShape(tx, project.id, shape, id);
  if (refused) return refused;
  const now = new Date();
  const data = {
    database_id: databaseId, name: shape.name, description: readText(state.description), columns: shape.columns as Prisma.InputJsonValue,
    foreign_keys: shape.foreignKeys as Prisma.InputJsonValue, indexes: shape.indexes as Prisma.InputJsonValue, updated_at: now,
  };
  await tx.databaseTable.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreCollection(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    const others = await tx.databaseCollection.findMany({ where: { project_id: project.id, id: { not: id } }, select: { fields: true } });
    if (others.some((other) => hasCollectionReference(other.fields as CollectionField[], id))) return failure(409, 'ERR_COLLECTION_REFERENCED');
    await tx.databaseCollection.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const databaseId = readText(state.databaseId) ?? '';
  if (!(await tx.database.findFirst({ where: { id: databaseId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATABASE_NOT_FOUND');
  // A data type deleted since the snapshot leaves the collection without one.
  const dataTypeId = readText(state.dataTypeId);
  const liveType = dataTypeId ? await tx.dataType.findFirst({ where: { id: dataTypeId, project_id: project.id }, select: { id: true } }) : null;
  const shape = {
    databaseId, name: readText(state.name) ?? 'collection', timestamps: state.timestamps !== false, fields: readList(state.fields) as CollectionField[],
    indexes: readList(state.indexes) as never,
  };
  const refused = await checkCollectionShape(tx, project.id, shape, id);
  if (refused) return refused;
  const now = new Date();
  const data = {
    database_id: databaseId, name: shape.name, description: readText(state.description), data_type_id: liveType ? dataTypeId : null, timestamps: shape.timestamps,
    fields: readJson(state.fields, []), indexes: readJson(state.indexes, []), updated_at: now,
  };
  await tx.databaseCollection.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

// A flow grants nothing: its nodes come back where their element still exists, its edges where their connection does.
async function restoreFlow(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await tx.flow.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'flow';
  if (await tx.flow.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_FLOW_NAME_EXISTS');
  const graph = readFlowGraph({ nodes: state.nodes, edges: state.edges });
  const labels = await readRefLabels(tx, project.id);
  const nodes = Object.fromEntries(Object.entries(graph.nodes).filter(([, node]) => refExists(labels, node.ref)));
  const live = new Set((await tx.connection.findMany({ where: { project_id: project.id, id: { in: Object.values(graph.edges).map((edge) => edge.connectionId) } }, select: { id: true } })).map((row) => row.id));
  const edges = Object.fromEntries(Object.entries(graph.edges).filter(([, edge]) => live.has(edge.connectionId) && edge.fromNode in nodes && edge.toNode in nodes));
  // A graph saved before positions were filled in gets them back, as a save would place them now.
  const placed = placeMissingPositions({ nodes, edges });
  const now = new Date();
  const data = { name, description: readText(state.description) ?? '', nodes: placed.nodes as Prisma.InputJsonValue, edges: placed.edges as Prisma.InputJsonValue, updated_at: now };
  const exists = await tx.flow.findFirst({ where: { id, project_id: project.id }, select: { id: true } });
  if (exists) await tx.flow.update({ where: { id }, data: { ...data, canvas_version: { increment: 1 } } });
  else await tx.flow.create({ data: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

// Own values and the value of a variable never reach the history, so there is nothing to write back.
async function restoreEnvironmentVariable(): Promise<ApiResponse | null> {
  return failure(400, 'ERR_ENV_VAR_RESTORE_NOT_SUPPORTED');
}

async function restoreRuleSet(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  const current = await tx.ruleSet.findFirst({ where: { id, project_id: project.id } });
  if (state === null) {
    if (current) {
      await releaseRuleSetFollowers(tx, project.id, current);
      await tx.ruleSet.delete({ where: { id } });
    }
    return null;
  }
  const name = readText(state.name) ?? 'rule set';
  const fieldType = readText(state.fieldType) ?? 'STRING';
  const others = await tx.ruleSet.findMany({ where: { project_id: project.id, id: { not: id } }, select: { name: true } });
  if (others.some((other) => other.name.trim().toLowerCase() === name.trim().toLowerCase())) return failure(409, 'ERR_RULE_SET_NAME_TAKEN');
  // The fields that follow the set were checked against its type, so a changed type would leave them on a set that does not fit.
  if (current && current.field_type.trim().toLowerCase() !== fieldType.trim().toLowerCase() && (await tx.field.count({ where: { project_id: project.id, rule_set_id: id } })) > 0) return failure(409, 'ERR_RULE_SET_IN_USE');
  const now = new Date();
  const data = { name, field_type: fieldType, description: readText(state.description), constraints: readJson(state.constraints, {}), updated_at: now };
  const suggestions = buildSuggestionRows(readList(state.suggestFor).filter((value): value is string => typeof value === 'string'));
  await tx.ruleSet.upsert({
    where: { id },
    update: { ...data, rule_set_suggestion: { deleteMany: {}, ...suggestions } },
    create: { id, project_id: project.id, ...data, rule_set_suggestion: suggestions, created_at: now },
  });
  return null;
}

async function restoreExternalTool(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    if (!(await readToolCanDelete(project, id)).canDelete) return failure(409, 'ERR_EXTERNAL_TOOL_IN_USE');
    await tx.externalTool.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'tool';
  const [tool, service] = await Promise.all([
    tx.externalTool.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } }),
    tx.service.findFirst({ where: { project_id: project.id, name }, select: { id: true } }),
  ]);
  if (tool || service) return failure(409, 'ERR_EXTERNAL_TOOL_NAME_TAKEN');
  const now = new Date();
  const data = { name, description: readText(state.description), updated_at: now };
  await tx.externalTool.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

/** The restorers of the modeling entity types of this module group; history.ts merges them with its own. */
export const modelingRestorers: Record<string, Restorer> = {
  FUNCTION: restoreFunction,
  PROCESS: restoreFunction,
  CONNECTION: restoreConnection,
  ACTOR: restoreActor,
  WORKLOAD: restoreWorkload,
  CRON_JOB: restoreCronJob,
  EVENT: restoreEvent,
  ENUM: restoreEnum,
  DATABASE: restoreDatabase,
  TABLE: restoreTable,
  COLLECTION: restoreCollection,
  ENVIRONMENT_VARIABLE: restoreEnvironmentVariable,
  RULE_SET: restoreRuleSet,
  EXTERNAL_TOOL: restoreExternalTool,
  FLOW: restoreFlow,
};

/** What the entity looks like now, as the history keeps it; undefined when the type is not one of these. */
export async function readModelingSnapshot(tx: Tx, projectId: string, type: string, id: string): Promise<Snapshot | null | undefined> {
  const wrap = <T>(row: T | null, build: (row: T) => unknown): Snapshot | null => (row ? toSnapshot(build(row)) : null);
  switch (type) {
    case 'FUNCTION':
    case 'PROCESS': return wrap(await tx.serviceFunction.findUnique({ where: { id } }), buildFunctionView);
    case 'CONNECTION': return wrap(await tx.connection.findFirst({ where: { id, project_id: projectId } }), connectionSnapshot);
    case 'ACTOR': return wrap(await tx.actor.findUnique({ where: { id } }), buildActorView);
    case 'WORKLOAD': return wrap(await tx.workload.findUnique({ where: { id }, include: includeServices }), buildWorkloadView);
    case 'CRON_JOB': return wrap(await tx.cronJob.findUnique({ where: { id } }), buildCronJobView);
    case 'EVENT': return wrap(await tx.event.findUnique({ where: { id } }), buildEventView);
    case 'ENUM': return wrap(await tx.enumDefinition.findUnique({ where: { id } }), buildEnumView);
    case 'DATABASE': return wrap(await tx.database.findUnique({ where: { id } }), buildDatabaseSnapshot);
    case 'TABLE': return wrap(await tx.databaseTable.findUnique({ where: { id } }), buildTableView);
    case 'COLLECTION': return wrap(await tx.databaseCollection.findUnique({ where: { id } }), buildCollectionView);
    case 'RULE_SET': return wrap(await tx.ruleSet.findUnique({ where: { id }, include: includeSuggestions }), buildRuleSetSnapshot);
    case 'EXTERNAL_TOOL': return wrap(await tx.externalTool.findUnique({ where: { id } }), buildExternalToolSnapshot);
    case 'FLOW': return wrap(await tx.flow.findUnique({ where: { id } }), buildFlowSnapshot);
    default: return undefined;
  }
}
