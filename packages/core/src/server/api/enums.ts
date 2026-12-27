import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { collectEnumIssues, ENUM_KINDS, namePattern, type EnumDefinition } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { findBrokenUsages, findEnumUsages, type EnumShape, type EnumUsage } from '../../modeling/enum-usages';
import { enumKinds } from '../../modeling/enum-values';
import { buildEnumView } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildCanDelete, failure, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_ENUM_NOT_FOUND';
const INVALID = 'ERR_ENUM_INVALID';

type Db = Pick<Prisma.TransactionClient, 'enumDefinition'>;

const enumValue = z.union([z.string({ error: INVALID }).min(1, INVALID).max(100, INVALID), z.number({ error: INVALID }).int(INVALID)]);
// The name pattern of the specification, as the SaaS service takes it.
const enumName = z.string({ error: INVALID }).trim().min(1, INVALID).max(100, INVALID).regex(namePattern, INVALID);
const description = z.string({ error: INVALID }).max(500, INVALID).nullable().optional();
const members = z
  .array(z.object({ name: enumName, value: enumValue, description: z.string({ error: INVALID }).max(500, INVALID).optional() }).strict(), { error: INVALID })
  .min(1, INVALID)
  .max(200, INVALID);
const createEnumSchema = z.object({ name: enumName, description, kind: z.enum(ENUM_KINDS, { error: INVALID }), members }).strict();
const updateEnumSchema = createEnumSchema.partial();

const findEnum = (projectId: string, id: string) => getDb().enumDefinition.findFirst({ where: { id, project_id: projectId } });

// The specification's own rules, so an enum that would fail at export is never stored; a name clash is a 409, the rest a 400.
export async function checkEnumShape(db: Db, projectId: string, shape: EnumShape, ownId: string): Promise<ApiResponse | null> {
  const others = await db.enumDefinition.findMany({ where: { project_id: projectId, id: { not: ownId } } });
  const enums = Object.fromEntries(others.map((row) => [row.id, { name: row.name, kind: enumKinds.toValue(row.kind), members: row.members as EnumDefinition['members'] }]));
  const issues = collectEnumIssues(ownId, shape, { enums });
  if (issues.length === 0) return null;
  if (issues.some(([path]) => path[0] === 'name')) return failure(409, 'ERR_ENUM_NAME_TAKEN');
  return { status: 400, body: { statusCode: 400, code: INVALID, details: issues.map(([path]) => ({ field: path.join('.'), code: INVALID })) } };
}

export async function checkEnumUsagesHold(db: Parameters<typeof findEnumUsages>[0], projectId: string, id: string, next: EnumShape): Promise<ApiResponse | null> {
  const broken = findBrokenUsages(await findEnumUsages(db, projectId, id), id, next);
  return broken.length === 0 ? null : failure(409, 'ERR_ENUM_REFERENCE_BROKEN', { usages: broken.map((usage) => usage.label).join(', ') });
}

async function createEnum(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createEnumSchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  const invalid = await checkEnumShape(db, project.id, input as EnumShape, 'new');
  if (invalid) return invalid;
  const now = new Date();
  const row = await transact(async (tx) => {
    const made = await tx.enumDefinition.create({
      data: { id: randomUUID(), project_id: project.id, name: input.name, description: input.description ?? null, kind: enumKinds.toMember(input.kind), members: input.members as Prisma.InputJsonValue, created_at: now, updated_at: now },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'ENUM', entityId: made.id, entityName: made.name, action: 'CREATED', state: buildEnumView(made) });
    return made;
  });
  return created(buildEnumView(row));
}

async function updateEnum(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateEnumSchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  const current = await findEnum(project.id, id);
  if (!current) return notFound(NOT_FOUND);
  const next = { name: input.name ?? current.name, kind: input.kind ?? enumKinds.toValue(current.kind), members: (input.members ?? current.members) as EnumShape['members'] };
  const refused = (await checkEnumShape(db, project.id, next, id)) ?? (await checkEnumUsagesHold(db, project.id, id, next));
  if (refused) return refused;
  const row = await transact(async (tx) => {
    const updated = await tx.enumDefinition.update({
      where: { id },
      data: {
        name: next.name,
        kind: enumKinds.toMember(next.kind),
        members: next.members as Prisma.InputJsonValue,
        ...(input.description !== undefined ? { description: input.description } : {}),
        updated_at: new Date(),
      },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'ENUM', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildEnumView(updated) });
    return updated;
  });
  return ok(buildEnumView(row));
}

// What names the enum: table columns, collection fields and data type fields.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const usages = await findEnumUsages(getDb(), project.id, id);
  const pick = (kind: EnumUsage['kind']) => usages.filter((usage) => usage.kind === kind).map(({ id: itemId, label }) => ({ id: itemId, label }));
  return buildCanDelete([
    { type: 'column', label: 'Table columns', items: pick('column') },
    { type: 'collectionField', label: 'Collection fields', items: pick('collectionField') },
    { type: 'field', label: 'Data type fields', items: pick('field') },
  ]);
}

// Refused while a column or field names it: nothing may dangle, and there is no cascade.
async function deleteEnum(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findEnum(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  const usages = await findEnumUsages(getDb(), project.id, id);
  if (usages.length > 0) return failure(409, 'ERR_ENUM_IN_USE', { usages: usages.map((usage) => usage.label).join(', ') });
  await transact(async (tx) => {
    recordVersion(tx, { projectId: project.id, entityType: 'ENUM', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.enumDefinition.delete({ where: { id } });
  });
  return ok(buildEnumView(row));
}

/** Answers project/<key>/enums/...: the named value sets. */
export async function handleEnums(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().enumDefinition.findMany({ where: { project_id: project.id }, orderBy: { name: 'asc' } });
      return ok(rows.map(buildEnumView));
    }
    return method === 'POST' ? createEnum(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findEnum(project.id, id);
      return row ? ok(buildEnumView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateEnum(project, id, request);
    return method === 'DELETE' ? deleteEnum(project, id) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findEnum(project.id, id)) ? ok(await readCanDelete(project, id)) : notFound(NOT_FOUND);
  return null;
}
