import { randomUUID } from 'node:crypto';
import {
  COLLECTION_ISSUES, collectionIssues, type Collection, type CollectionField, type DatabaseEngine, type DatabaseKind, type EnumDefinition,
} from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { dropCollectionReferences, hasCollectionReference } from '../../modeling/collections';
import { databaseKinds, enumKinds } from '../../modeling/enum-values';
import { buildCollectionView } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { collectionBodySchema, createCollectionRequestSchema } from '../../schemas/collection';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_COLLECTION_NOT_FOUND';
const INVALID = 'ERR_COLLECTION_INVALID';

type Tx = Prisma.TransactionClient;
type Shape = Pick<Collection, 'databaseId' | 'name' | 'timestamps' | 'fields' | 'indexes'>;

const findCollection = (projectId: string, id: string) => getDb().databaseCollection.findFirst({ where: { id, project_id: projectId } });

/** The specification's own rules (collectionIssues), so a collection that would fail at export is never stored; null when it holds. */
export async function checkCollectionShape(db: Pick<Tx, 'database' | 'databaseCollection' | 'databaseTable' | 'enumDefinition'>, projectId: string, shape: Shape, ownId: string): Promise<ApiResponse | null> {
  const [databases, collections, tables, enumRows] = await Promise.all([
    db.database.findMany({ where: { project_id: projectId }, select: { id: true, engine: true, kind: true } }),
    db.databaseCollection.findMany({ where: { project_id: projectId, id: { not: ownId } }, select: { id: true, database_id: true, name: true } }),
    db.databaseTable.findMany({ where: { project_id: projectId }, select: { id: true } }),
    db.enumDefinition.findMany({ where: { project_id: projectId }, select: { id: true, name: true, kind: true, members: true } }),
  ]);
  const issues = collectionIssues(ownId, shape as Collection, {
    databases: Object.fromEntries(databases.map((row) => [row.id, { engine: row.engine as DatabaseEngine, kind: databaseKinds.toValue(row.kind) }])),
    collections: Object.fromEntries([...collections.map((row) => [row.id, { databaseId: row.database_id, name: row.name }] as const), [ownId, shape]]),
    tables: Object.fromEntries(tables.map((row) => [row.id, row])),
    enums: Object.fromEntries(enumRows.map((row) => [row.id, { name: row.name, kind: enumKinds.toValue(row.kind), members: row.members as EnumDefinition['members'] }])),
  });
  if (issues.length === 0) return null;
  if (issues.some(([, message]) => message === COLLECTION_ISSUES.nameTaken)) return failure(409, 'ERR_COLLECTION_NAME_TAKEN');
  return { status: 400, body: { statusCode: 400, code: INVALID, details: issues.map(([path]) => ({ field: path.join('.'), code: INVALID })) } };
}

const readColumns = (input: { name: string; description?: string | null; dataTypeId?: string | null; timestamps: boolean; fields: unknown; indexes: unknown }) => ({
  name: input.name,
  description: input.description || null,
  data_type_id: input.dataTypeId ?? null,
  timestamps: input.timestamps,
  fields: input.fields as Prisma.InputJsonValue,
  indexes: input.indexes as Prisma.InputJsonValue,
});

async function createCollection(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createCollectionRequestSchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  if (!(await db.database.findFirst({ where: { id: input.databaseId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATABASE_NOT_FOUND');
  if (input.dataTypeId && !(await db.dataType.findFirst({ where: { id: input.dataTypeId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATA_TYPE_NOT_FOUND');
  const invalid = await checkCollectionShape(db, project.id, input as Shape, 'new');
  if (invalid) return invalid;
  const now = new Date();
  const row = await transact(async (tx) => {
    const made = await tx.databaseCollection.create({ data: { id: randomUUID(), project_id: project.id, database_id: input.databaseId, ...readColumns(input), created_at: now, updated_at: now } });
    recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: made.id, entityName: made.name, action: 'CREATED', state: buildCollectionView(made) });
    return made;
  });
  return created(buildCollectionView(row));
}

// PUT replaces the whole collection; the database it belongs to never changes.
async function replaceCollection(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(collectionBodySchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  const current = await findCollection(project.id, id);
  if (!current) return notFound(NOT_FOUND);
  if (input.dataTypeId && !(await db.dataType.findFirst({ where: { id: input.dataTypeId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATA_TYPE_NOT_FOUND');
  const invalid = await checkCollectionShape(db, project.id, { ...input, databaseId: current.database_id } as Shape, id);
  if (invalid) return invalid;
  const row = await transact(async (tx) => {
    const updated = await tx.databaseCollection.update({ where: { id }, data: { ...readColumns(input), updated_at: new Date() } });
    recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildCollectionView(updated) });
    return updated;
  });
  return ok(buildCollectionView(row));
}

const buildReferencingGroup = (referencing: { id: string; name: string }[]) => ({
  type: 'collection',
  label: 'Collections that reference it',
  items: referencing.map((other) => ({ id: other.id, label: other.name })),
});

// Another collection's reference field blocks, its ObjectIds would point at nothing; the database and the data type stay.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete | null> {
  const db = getDb();
  const row = await findCollection(project.id, id);
  if (!row) return null;
  const [others, database, dataType] = await Promise.all([
    db.databaseCollection.findMany({ where: { project_id: project.id, id: { not: id } }, select: { id: true, name: true, fields: true } }),
    db.database.findUnique({ where: { id: row.database_id }, select: { id: true, name: true } }),
    row.data_type_id ? db.dataType.findUnique({ where: { id: row.data_type_id }, select: { id: true, name: true } }) : null,
  ]);
  const referencing = others.filter((other) => hasCollectionReference(other.fields as CollectionField[], id));
  return buildCanDelete(
    [buildReferencingGroup(referencing)],
    [
      { type: 'database', label: 'Database', items: database ? [{ id: database.id, label: database.name }] : [] },
      { type: 'data-type', label: 'Data type', items: dataType ? [{ id: dataType.id, label: dataType.name }] : [] },
    ],
  );
}

// With cascade the reference fields of other collections that point here lose their reference instead of refusing; those collections stay.
async function deleteCollection(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const row = await findCollection(project.id, id);
  const check = await readCanDelete(project, id);
  if (!row || !check) return notFound(NOT_FOUND);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_COLLECTION_REFERENCED', check);
    const refused = checkDeletePlan(check, request.query.get('plan'));
    if (refused) return refused;
  }
  const view = buildCollectionView(row);
  await transact(async (tx) => {
    const others = await tx.databaseCollection.findMany({ where: { project_id: project.id, id: { not: id } } });
    for (const other of others.filter((each) => hasCollectionReference(each.fields as CollectionField[], id))) {
      const kept = dropCollectionReferences(other.fields as CollectionField[], new Set([id]));
      const updated = await tx.databaseCollection.update({ where: { id: other.id }, data: { fields: kept as Prisma.InputJsonValue, updated_at: new Date() } });
      recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: other.id, entityName: other.name, action: 'UPDATED', state: buildCollectionView(updated) });
    }
    recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.databaseCollection.delete({ where: { id } });
  });
  return ok(view);
}

/** Answers project/<key>/collections/...: the collections of the document databases. */
export async function handleCollections(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().databaseCollection.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
      return ok(rows.map(buildCollectionView));
    }
    return method === 'POST' ? createCollection(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findCollection(project.id, id);
      return row ? ok(buildCollectionView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PUT' || method === 'PATCH') return replaceCollection(project, id, request);
    return method === 'DELETE' ? deleteCollection(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') {
    const check = await readCanDelete(project, id);
    return check ? ok(check) : notFound(NOT_FOUND);
  }
  return null;
}
