import { placeMissingPositions, type CollectionField, type EnumDefinition, type Table } from '@genara-io/model';
import { toSnapshot, type Snapshot } from '../../history';
import { hasCollectionReference, hasTableReference } from '../../modeling/collections';
import { findEnumUsages, type EnumShape } from '../../modeling/enum-usages';
import {
  buildCollectionView, buildCronJobView, buildDatabaseSnapshot, buildEnumView, buildEventView, buildProcessView, buildTableView,
} from '../../modeling/views';
import { buildExternalToolSnapshot, buildRuleSetSnapshot } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { readToolCanDelete } from './external-tools';
import { releaseRuleSetFollowers } from './rule-sets';
import { checkCollectionShape } from './collections';
import { checkEnumShape, checkEnumUsagesHold } from './enums';
import { notFound, type ApiResponse } from './respond';
import { failure, type ProjectRow } from './support';
import { keepProjectRefs } from './workflow-support';
import { parseCanvas } from '../../modeling/workflow-graph';
import { buildWorkflowSnapshot } from '../../modeling/views';
import { checkTableShape } from './tables';

type Tx = Prisma.TransactionClient;
type Restorer = (tx: Tx, project: ProjectRow, id: string, state: Snapshot | null) => Promise<ApiResponse | null>;

const readText = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const readList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const readJson = (value: unknown, fallback: Prisma.InputJsonValue): Prisma.InputJsonValue => (value === undefined || value === null ? fallback : (value as Prisma.InputJsonValue));

async function restoreProcess(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await tx.process.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const serviceId = readText(state.serviceId) ?? '';
  const name = readText(state.name) ?? 'process';
  if (!(await tx.service.findFirst({ where: { id: serviceId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_SERVICE_NOT_FOUND');
  if (await tx.process.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_PROCESS_NAME_EXISTS');
  const now = new Date();
  const data = { service_id: serviceId, name, description: readText(state.description) ?? '', updated_at: now };
  await tx.process.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreCronJob(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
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
  const shape: EnumShape = { name: readText(state.name) ?? 'enum', kind: (readText(state.kind) ?? 'string') as EnumDefinition['kind'], members: readList(state.members) as EnumDefinition['members'] };
  const refused = (await checkEnumShape(tx, project.id, shape, id)) ?? (await checkEnumUsagesHold(tx, project.id, id, shape));
  if (refused) return refused;
  const now = new Date();
  const data = { name: shape.name, description: readText(state.description), kind: shape.kind, members: shape.members as Prisma.InputJsonValue, updated_at: now };
  await tx.enumDefinition.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
  return null;
}

async function restoreDatabase(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    const [tables, collections] = await Promise.all([tx.databaseTable.count({ where: { database_id: id } }), tx.databaseCollection.count({ where: { database_id: id } })]);
    if (tables + collections > 0) return failure(409, 'ERR_DATABASE_IN_USE');
    await tx.database.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'database';
  if (await tx.database.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_DATABASE_NAME_TAKEN');
  const now = new Date();
  const data = {
    name, description: readText(state.description), kind: readText(state.kind) ?? 'relational', engine: readText(state.engine) ?? 'postgresql',
    validation: readText(state.validation), updated_at: now,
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

async function restoreWorkflow(tx: Tx, project: ProjectRow, id: string, state: Snapshot | null): Promise<ApiResponse | null> {
  if (state === null) {
    await tx.workflow.deleteMany({ where: { id, project_id: project.id } });
    return null;
  }
  const name = readText(state.name) ?? 'workflow';
  if (await tx.workflow.findFirst({ where: { project_id: project.id, name, id: { not: id } }, select: { id: true } })) return failure(409, 'ERR_WORKFLOW_NAME_EXISTS');
  const now = new Date();
  const canvas = parseCanvas(state.canvas);
  // A canvas saved before positions were filled in gets them back, as a save would place them now.
  const kept = canvas ? placeMissingPositions(await keepProjectRefs(tx, project.id, canvas)) : null;
  const data = { name, description: readText(state.description) ?? '', ...(kept ? { elements: kept.elements as Prisma.InputJsonValue, connectors: kept.connectors as Prisma.InputJsonValue } : {}), updated_at: now };
  const exists = await tx.workflow.findFirst({ where: { id, project_id: project.id }, select: { id: true } });
  if (exists) await tx.workflow.update({ where: { id }, data: { ...data, canvas_version: { increment: 1 } } });
  else await tx.workflow.create({ data: { id, project_id: project.id, ...data, created_at: now } });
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
  const data = { name, field_type: fieldType, description: readText(state.description), constraints: readJson(state.constraints, {}), suggest_for: readJson(state.suggestFor, []), updated_at: now };
  await tx.ruleSet.upsert({ where: { id }, update: data, create: { id, project_id: project.id, ...data, created_at: now } });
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
  PROCESS: restoreProcess,
  CRON_JOB: restoreCronJob,
  EVENT: restoreEvent,
  ENUM: restoreEnum,
  DATABASE: restoreDatabase,
  TABLE: restoreTable,
  COLLECTION: restoreCollection,
  ENVIRONMENT_VARIABLE: restoreEnvironmentVariable,
  RULE_SET: restoreRuleSet,
  EXTERNAL_TOOL: restoreExternalTool,
  WORKFLOW: restoreWorkflow,
};

/** What the entity looks like now, as the history keeps it; undefined when the type is not one of these. */
export async function readModelingSnapshot(tx: Tx, type: string, id: string): Promise<Snapshot | null | undefined> {
  const wrap = <T>(row: T | null, build: (row: T) => unknown): Snapshot | null => (row ? toSnapshot(build(row)) : null);
  switch (type) {
    case 'PROCESS': return wrap(await tx.process.findUnique({ where: { id } }), buildProcessView);
    case 'CRON_JOB': return wrap(await tx.cronJob.findUnique({ where: { id } }), buildCronJobView);
    case 'EVENT': return wrap(await tx.event.findUnique({ where: { id } }), buildEventView);
    case 'ENUM': return wrap(await tx.enumDefinition.findUnique({ where: { id } }), buildEnumView);
    case 'DATABASE': return wrap(await tx.database.findUnique({ where: { id } }), buildDatabaseSnapshot);
    case 'TABLE': return wrap(await tx.databaseTable.findUnique({ where: { id } }), buildTableView);
    case 'COLLECTION': return wrap(await tx.databaseCollection.findUnique({ where: { id } }), buildCollectionView);
    case 'RULE_SET': return wrap(await tx.ruleSet.findUnique({ where: { id } }), buildRuleSetSnapshot);
    case 'EXTERNAL_TOOL': return wrap(await tx.externalTool.findUnique({ where: { id } }), buildExternalToolSnapshot);
    case 'WORKFLOW': return wrap(await tx.workflow.findUnique({ where: { id } }), buildWorkflowSnapshot);
    default: return undefined;
  }
}
