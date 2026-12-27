import { randomUUID } from 'node:crypto';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { buildDataTypeView, buildRuleSetSnapshot, buildRuleSetView, includeSuggestions, type RuleSetRow, type RuleSetUsageView } from '../../modeling/views';
import { Prisma, type RuleSet } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { attachRuleSetFieldsSchema, createRuleSetSchema, updateRuleSetSchema } from '../../schemas/rule-set';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildCanDelete, failure, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_RULE_SET_NOT_FOUND';
const NAME_TAKEN = 'ERR_RULE_SET_NAME_TAKEN';
const IN_USE = 'ERR_RULE_SET_IN_USE';
const FIELDS_INVALID = 'ERR_RULE_SET_FIELDS_INVALID';
const TYPE_MISMATCH = 'ERR_RULE_SET_TYPE_MISMATCH';

type Tx = Prisma.TransactionClient;
type Db = Pick<Prisma.TransactionClient, 'field' | 'ruleSet'>;

const compareText = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: 'base' });
const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

// Field names compare case-insensitively, so they are stored lower-case and once.
export const buildSuggestionRows = (names: string[]) => ({ create: [...new Set(names.map((name) => name.trim().toLowerCase()))].map((name) => ({ field_name: name })) });

/** The set's rules under the field's own: the field's keyword wins where both have one. */
export function mergeRuleSetConstraints(setConstraints: Prisma.JsonValue, own: Prisma.JsonValue): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const merged = { ...(setConstraints as object | null), ...(own as object | null) };
  return Object.keys(merged).length > 0 ? (merged as Prisma.InputJsonValue) : Prisma.DbNull;
}

const findRuleSet = (projectId: string, id: string) => getDb().ruleSet.findFirst({ where: { id, project_id: projectId }, include: includeSuggestions });

// Unique per project regardless of case; the database cannot index lower(name), so the names are read.
async function findNameClash(db: Db, projectId: string, name: string, exceptId?: string): Promise<boolean> {
  const rows = await db.ruleSet.findMany({ where: { project_id: projectId, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true } });
  return rows.some((row) => sameText(row.name, name));
}

type FollowerRow = { id: string; name: string; rule_set_id: string | null; parent_data_type_id: string; data_type: { name: string } };

const readFollowers = (db: Db, projectId: string, ruleSetIds: string[]): Promise<FollowerRow[]> =>
  db.field.findMany({
    where: { project_id: projectId, rule_set_id: { in: ruleSetIds } },
    select: { id: true, name: true, rule_set_id: true, parent_data_type_id: true, data_type: { select: { name: true } } },
  });

const buildUsage = (rows: FollowerRow[]): RuleSetUsageView[] =>
  rows
    .map((row) => ({ fieldId: row.id, fieldName: row.name, dataTypeId: row.parent_data_type_id, dataTypeName: row.data_type.name }))
    .sort((a, b) => compareText(a.dataTypeName, b.dataTypeName) || compareText(a.fieldName, b.fieldName));

async function readView(db: Db, row: RuleSetRow) {
  return buildRuleSetView(row, buildUsage(await readFollowers(db, row.project_id, [row.id])));
}

// A field is part of its data type, so a change to followers is a change of those types in the history.
async function recordFieldChanges(tx: Tx, projectId: string, parentIds: Iterable<string>): Promise<void> {
  for (const parentId of new Set(parentIds)) {
    const saved = await tx.dataType.findUnique({ where: { id: parentId }, include: { field: true, derivation: true } });
    if (saved) recordVersion(tx, { projectId, entityType: 'DATA_TYPE', entityId: parentId, entityName: saved.name, action: 'UPDATED', state: buildDataTypeView(saved) });
  }
}

/** No rule is lost: every follower keeps the rules of the set as its own; the history of those types is written. */
export async function releaseRuleSetFollowers(tx: Tx, projectId: string, set: Pick<RuleSet, 'id' | 'constraints'>): Promise<void> {
  const followers = await tx.field.findMany({ where: { project_id: projectId, rule_set_id: set.id }, select: { id: true, constraints: true, parent_data_type_id: true } });
  for (const field of followers) {
    await tx.field.update({ where: { id: field.id }, data: { rule_set_id: null, constraints: mergeRuleSetConstraints(set.constraints, field.constraints), updated_at: new Date() } });
  }
  await recordFieldChanges(tx, projectId, followers.map((field) => field.parent_data_type_id));
}

async function listRuleSets(project: ProjectRow): Promise<ApiResponse> {
  const db = getDb();
  const [rows, followers] = await Promise.all([db.ruleSet.findMany({ where: { project_id: project.id }, include: includeSuggestions }), db.field.findMany({
    where: { project_id: project.id, rule_set_id: { not: null } },
    select: { id: true, name: true, rule_set_id: true, parent_data_type_id: true, data_type: { select: { name: true } } },
  })]);
  const views = rows.map((row) => buildRuleSetView(row, buildUsage(followers.filter((field) => field.rule_set_id === row.id))));
  return ok(views.sort((a, b) => compareText(a.name, b.name)));
}

async function createRuleSet(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createRuleSetSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, fieldType, description, constraints, suggestFor } = parsed.value;
  const db = getDb();
  if (await findNameClash(db, project.id, name)) return failure(409, NAME_TAKEN);
  const now = new Date();
  const row = await transact(async (tx) => {
    const set = await tx.ruleSet.create({
      data: {
        id: randomUUID(), project_id: project.id, name, field_type: fieldType, description: description || null,
        constraints: constraints as Prisma.InputJsonValue, rule_set_suggestion: buildSuggestionRows(suggestFor ?? []), created_at: now, updated_at: now,
      },
      include: includeSuggestions,
    });
    recordVersion(tx, { projectId: project.id, entityType: 'RULE_SET', entityId: set.id, entityName: name, action: 'CREATED', state: buildRuleSetSnapshot(set) });
    return set;
  });
  return created(await readView(db, row));
}

async function updateRuleSet(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateRuleSetSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, fieldType, description, constraints, suggestFor } = parsed.value;
  const db = getDb();
  const current = await findRuleSet(project.id, id);
  if (!current) return notFound(NOT_FOUND);
  if (name !== undefined && (await findNameClash(db, project.id, name, id))) return failure(409, NAME_TAKEN);
  // The fields were checked against the old type; a new one would leave them on a set that does not fit.
  if (fieldType !== undefined && !sameText(fieldType, current.field_type) && (await readFollowers(db, project.id, [id])).length > 0) return failure(409, IN_USE);
  const row = await transact(async (tx) => {
    const updated = await tx.ruleSet.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(fieldType !== undefined ? { field_type: fieldType } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(constraints !== undefined ? { constraints: constraints as Prisma.InputJsonValue } : {}),
        ...(suggestFor !== undefined ? { rule_set_suggestion: { deleteMany: {}, ...buildSuggestionRows(suggestFor) } } : {}),
        updated_at: new Date(),
      },
      include: includeSuggestions,
    });
    recordVersion(tx, { projectId: project.id, entityType: 'RULE_SET', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildRuleSetSnapshot(updated) });
    return updated;
  });
  return ok(await readView(db, row));
}

// A set never blocks: its followers keep its rules on their own, which the dialog lists as kept.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const followers = await readFollowers(getDb(), project.id, [id]);
  return buildCanDelete([], [{ type: 'field', label: 'Fields that follow it, with their rules kept', items: followers.map((field) => ({ id: field.id, label: `${field.data_type.name}.${field.name}` })) }]);
}

async function deleteRuleSet(project: ProjectRow, id: string): Promise<ApiResponse> {
  const set = await findRuleSet(project.id, id);
  if (!set) return notFound(NOT_FOUND);
  await transact(async (tx) => {
    await releaseRuleSetFollowers(tx, project.id, set);
    recordVersion(tx, { projectId: project.id, entityType: 'RULE_SET', entityId: id, entityName: set.name, action: 'DELETED', state: null });
    await tx.ruleSet.delete({ where: { id } });
  });
  return ok();
}

// Every name a field's type goes by: the stored id and, for a project type, its name; the editor shows the latter.
async function readFieldTypeNames(db: Db & Pick<Prisma.TransactionClient, 'dataType'>, projectId: string, fields: { id: string; data_type_id: string; is_predefined_data_type: boolean }[]): Promise<Map<string, string[]>> {
  const customIds = fields.filter((field) => !field.is_predefined_data_type).map((field) => field.data_type_id);
  const custom = customIds.length > 0 ? await db.dataType.findMany({ where: { project_id: projectId, id: { in: customIds } }, select: { id: true, name: true } }) : [];
  const nameById = new Map(custom.map((row) => [row.id, row.name]));
  return new Map(fields.map((field) => [field.id, [field.data_type_id, nameById.get(field.data_type_id)].filter((name): name is string => name !== undefined)]));
}

async function attachFields(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(attachRuleSetFieldsSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { fieldIds } = parsed.value;
  const db = getDb();
  const set = await findRuleSet(project.id, id);
  if (!set) return notFound(NOT_FOUND);
  const wanted = [...new Set(fieldIds)];
  const fields = await db.field.findMany({ where: { project_id: project.id, id: { in: wanted } }, select: { id: true, data_type_id: true, is_predefined_data_type: true, parent_data_type_id: true, rule_set_id: true } });
  if (fields.length !== wanted.length) return failure(400, FIELDS_INVALID);
  const names = await readFieldTypeNames(db, project.id, fields);
  if (fields.some((field) => !(names.get(field.id) ?? []).some((name) => sameText(name, set.field_type)))) return failure(400, TYPE_MISMATCH);
  await transact(async (tx) => {
    await tx.field.updateMany({ where: { project_id: project.id, id: { in: wanted } }, data: { rule_set_id: id, updated_at: new Date() } });
    await recordFieldChanges(tx, project.id, fields.filter((field) => field.rule_set_id !== id).map((field) => field.parent_data_type_id));
  });
  return ok(await readView(db, set));
}

// The field keeps only its own rules; the set's leave with it.
async function detachField(project: ProjectRow, id: string, fieldId: string): Promise<ApiResponse> {
  const db = getDb();
  const set = await findRuleSet(project.id, id);
  if (!set) return notFound(NOT_FOUND);
  const field = await db.field.findFirst({ where: { id: fieldId, project_id: project.id }, select: { id: true, parent_data_type_id: true, rule_set_id: true } });
  if (!field) return failure(400, FIELDS_INVALID);
  if (field.rule_set_id === id) {
    await transact(async (tx) => {
      await tx.field.update({ where: { id: fieldId }, data: { rule_set_id: null, updated_at: new Date() } });
      await recordFieldChanges(tx, project.id, [field.parent_data_type_id]);
    });
  }
  return ok(await readView(db, set));
}

/** Answers project/<key>/rule-sets/...: validation rules for fields, and which fields follow them. */
export async function handleRuleSets(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested, fieldId] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listRuleSets(project);
    return method === 'POST' ? createRuleSet(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findRuleSet(project.id, id);
      return row ? ok(await readView(getDb(), row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateRuleSet(project, id, request);
    return method === 'DELETE' ? deleteRuleSet(project, id) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findRuleSet(project.id, id)) ? ok(await readCanDelete(project, id)) : notFound(NOT_FOUND);
  if (nested === 'fields' && !fieldId && method === 'POST') return attachFields(project, id, request);
  if (nested === 'fields' && fieldId && method === 'DELETE') return detachField(project, id, fieldId);
  return null;
}
