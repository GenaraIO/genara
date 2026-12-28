import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DATABASE_ENGINES, DatabaseSchema, resolveKind, type CollectionField, type DatabaseEngine, type DatabaseKind, type DocumentValidation, type Table } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { dropCollectionReferences } from '../../modeling/collections';
import { databaseKinds, documentValidations } from '../../modeling/enum-values';
import { planElementJoin } from '../../modeling/plugin-elements';
import { buildCollectionView, buildDatabaseSnapshot, buildTableView } from '../../modeling/views';
import { Prisma, type Database } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { accessLevelSchema, resourceBodySchema, type AccessLevel } from '../../schemas/resource';
import { pickEngine, readPersistencePlugins } from '../../modeling/database-engines';
import { readProjectAccess } from './graph-support';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { cutElements } from './graph-support';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, findConnectionGroups, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_DATABASE_NOT_FOUND';
const DEFAULT_VALIDATION = 'strict';

type Db = Pick<Prisma.TransactionClient, 'databaseTable' | 'databaseCollection'>;

const findDatabase = (projectId: string, id: string) => getDb().database.findFirst({ where: { id, project_id: projectId } });

async function readCounts(db: Db, projectId: string) {
  const [tables, collections, installed] = await Promise.all([
    db.databaseTable.groupBy({ by: ['database_id'], where: { project_id: projectId }, _count: { _all: true } }),
    db.databaseCollection.groupBy({ by: ['database_id'], where: { project_id: projectId }, _count: { _all: true } }),
    readPersistencePlugins(projectId),
  ]);
  return { tables: new Map(tables.map((group) => [group.database_id, group._count._all])), collections: new Map(collections.map((group) => [group.database_id, group._count._all])), installed };
}

type AccessView = { serviceId: string; level: AccessLevel; flows: { id: string; name: string }[] };

// What the connections grant on each database, per database id: the same access the plugins read at render.
async function readDatabaseAccess(projectId: string): Promise<Map<string, AccessView[]>> {
  const access = await readProjectAccess(getDb(), projectId);
  const byDatabase = new Map<string, AccessView[]>();
  for (const entry of access.resources) {
    if (entry.kind !== 'database') continue;
    const view = { serviceId: entry.serviceId, level: entry.level, flows: entry.flowIds.map((id) => ({ id, name: access.flowNames[id] ?? id })) };
    byDatabase.set(entry.resourceId, [...(byDatabase.get(entry.resourceId) ?? []), view]);
  }
  for (const list of byDatabase.values()) list.sort((a, b) => a.serviceId.localeCompare(b.serviceId));
  return byDatabase;
}

// What the UI lists: the engine of the installed plugin that serves it (else the legacy one of the kind), the content counts and the access the connections grant.
function buildDatabaseView(row: Database, counts: Awaited<ReturnType<typeof readCounts>>, access: AccessView[] = []) {
  const kind = resolveKind({ kind: databaseKinds.toValue(row.kind), engine: row.engine as DatabaseEngine });
  const base = { id: row.id, name: row.name, description: row.description, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(), access };
  const tables = counts.tables.get(row.id) ?? 0;
  const engine = pickEngine(counts.installed, { id: row.id, kind });
  if (kind === 'relational') return { ...base, kind, engine: engine ?? 'postgresql', tables };
  if (kind === 'collection') return { ...base, kind, engine: engine ?? 'mongodb', validation: row.validation ? documentValidations.toValue(row.validation) : DEFAULT_VALIDATION, tables, collections: counts.collections.get(row.id) ?? 0 };
  return engine ? { ...base, kind, engine } : { ...base, kind };
}

async function readView(row: Database): Promise<ReturnType<typeof buildDatabaseView>> {
  const [counts, access] = await Promise.all([readCounts(getDb(), row.project_id), readDatabaseAccess(row.project_id)]);
  return buildDatabaseView(row, counts, access.get(row.id) ?? []);
}

const readKindColumns = (kind: DatabaseKind, validation: DocumentValidation | undefined) => ({
  kind: databaseKinds.toMember(kind),
  ...(kind === 'collection' ? { engine: 'mongodb', validation: documentValidations.toMember(validation ?? DEFAULT_VALIDATION) } : { engine: 'postgresql' }),
});

// The name rule of the specification, so a name that would fail at export is never stored.
const isValidName = (name: string): boolean => DatabaseSchema.shape.name.safeParse(name).success;

// engine is the field of old projects: postgresql or mongodb, read as the kind it stands for; the plugin chooses the engine.
const createBodySchema = resourceBodySchema.extend({ engine: z.string().trim().optional() });
const ENGINE_INVALID = 'ERR_DATABASE_ENGINE_INVALID';

/** An engine that is none of the legacy two, or contradicts the kind: refused with the way to the engine that was meant. */
function checkEngine(engine: string | undefined, kind: DatabaseKind | undefined): ApiResponse | null {
  if (engine === undefined) return null;
  const known = (DATABASE_ENGINES as readonly string[]).includes(engine);
  if (known && (kind === undefined || resolveKind({ engine: engine as DatabaseEngine }) === kind)) return null;
  const reason = known
    ? `engine ${engine} is no ${kind} database; leave --engine out, --kind says what the database holds`
    : `the plugin chooses the engine, not --engine: give --kind relational and enable genara/sqlite or genara/postgresql (collection: genara/mongodb); --engine takes only ${DATABASE_ENGINES.join(' or ')}, as old projects stored it`;
  return { status: 400, body: { statusCode: 400, code: ENGINE_INVALID, details: [{ field: 'engine', code: ENGINE_INVALID, params: { reason } }] } };
}

const findNameClash = (projectId: string, name: string, exceptId?: string) =>
  getDb().database.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });

async function createDatabase(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createBodySchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, validation, engine } = parsed.value;
  const refused = checkEngine(engine, parsed.value.kind);
  if (refused) return refused;
  const kind: DatabaseKind = parsed.value.kind ?? resolveKind({ engine: engine as DatabaseEngine | undefined });
  if (!isValidName(name)) return failure(400, 'ERR_RESOURCE_NAME_INVALID');
  if (validation !== undefined && kind !== 'collection') return failure(400, 'ERR_DATABASE_OPTION_INVALID');
  if (await findNameClash(project.id, name)) return failure(409, 'ERR_DATABASE_NAME_TAKEN');
  const now = new Date();
  const join = await planElementJoin(project.id);
  const row = await transact(async (tx) => {
    const made = await tx.database.create({
      data: { id: randomUUID(), project_id: project.id, name, description: description ?? null, ...readKindColumns(kind, validation), created_at: now, updated_at: now },
    });
    await join(tx, { type: 'database', id: made.id, kind });
    recordVersion(tx, { projectId: project.id, entityType: 'DATABASE', entityId: made.id, entityName: name, action: 'CREATED', state: buildDatabaseSnapshot(made) });
    return made;
  });
  return created(buildDatabaseView(row, { tables: new Map(), collections: new Map(), installed: await readPersistencePlugins(project.id) }));
}

async function updateDatabase(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(resourceBodySchema.partial(), request.body);
  if ('response' in parsed) return parsed.response;
  const { name, description, validation } = parsed.value;
  const current = await findDatabase(project.id, id);
  if (!current) return notFound(NOT_FOUND);
  if (validation !== undefined && databaseKinds.toValue(current.kind) !== 'collection') return failure(400, 'ERR_DATABASE_OPTION_INVALID');
  if (name !== undefined) {
    if (!isValidName(name)) return failure(400, 'ERR_RESOURCE_NAME_INVALID');
    if (await findNameClash(project.id, name, id)) return failure(409, 'ERR_DATABASE_NAME_TAKEN');
  }
  const row = await transact(async (tx) => {
    const updated = await tx.database.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(validation !== undefined ? { validation: documentValidations.toMember(validation) } : {}), updated_at: new Date() },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'DATABASE', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildDatabaseSnapshot(updated) });
    return updated;
  });
  return ok(await readView(row));
}

// Tables and collections of other databases that point into this one; a cascade cuts those links and leaves them standing.
async function readOutsideLinks(db: Db, projectId: string, id: string) {
  const [inside, insideCollections, otherTables, otherCollections] = await Promise.all([
    db.databaseTable.findMany({ where: { project_id: projectId, database_id: id }, orderBy: { name: 'asc' } }),
    db.databaseCollection.findMany({ where: { project_id: projectId, database_id: id }, orderBy: { name: 'asc' } }),
    db.databaseTable.findMany({ where: { project_id: projectId, database_id: { not: id } }, orderBy: { name: 'asc' } }),
    db.databaseCollection.findMany({ where: { project_id: projectId, database_id: { not: id } }, orderBy: { name: 'asc' } }),
  ]);
  const tableIds = new Set(inside.map((table) => table.id));
  const collectionIds = new Set(insideCollections.map((collection) => collection.id));
  const cutTables = otherTables.filter((other) => (other.foreign_keys as Table['foreignKeys']).some((key) => tableIds.has(key.targetTableId)));
  const cutCollections = otherCollections.filter((other) => {
    const fields = other.fields as CollectionField[];
    return JSON.stringify(dropCollectionReferences(fields, collectionIds)) !== JSON.stringify(fields);
  });
  return { inside, insideCollections, cutTables, cutCollections, tableIds, collectionIds };
}

async function readCanDelete(project: ProjectRow, id: string, db: Db = getDb()): Promise<CanDelete> {
  const links = await readOutsideLinks(db, project.id, id);
  const connected = await findConnectionGroups(project.id, [id]);
  const items = (rows: { id: string; name: string }[]) => rows.map((row) => ({ id: row.id, label: row.name }));
  return buildCanDelete([
    { type: 'table', label: 'Tables', items: items(links.inside) },
    { type: 'collection', label: 'Collections', items: items(links.insideCollections) },
    { type: 'collection-reference', label: 'Collections of other databases with a reference into it', items: items(links.cutCollections) },
    { type: 'foreign-key', label: 'Tables of other databases with a foreign key into it', items: items(links.cutTables) },
    ...connected,
  ]);
}

async function deleteDatabase(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const database = await findDatabase(project.id, id);
  if (!database) return notFound(NOT_FOUND);
  const check = await readCanDelete(project, id);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_DATABASE_IN_USE', check);
    const refused = checkDeletePlan(check, request.query.get('plan'));
    if (refused) return refused;
  }
  const view = await readView(database);
  await transact(async (tx) => {
    await cutElements(tx, project.id, [id]);
    const links = await readOutsideLinks(tx, project.id, id);
    for (const other of links.cutTables) {
      const kept = (other.foreign_keys as Table['foreignKeys']).filter((key) => !links.tableIds.has(key.targetTableId));
      const updated = await tx.databaseTable.update({ where: { id: other.id }, data: { foreign_keys: kept as Prisma.InputJsonValue, updated_at: new Date() } });
      recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: other.id, entityName: other.name, action: 'UPDATED', state: buildTableView(updated) });
    }
    for (const other of links.cutCollections) {
      const kept = dropCollectionReferences(other.fields as CollectionField[], links.collectionIds);
      const updated = await tx.databaseCollection.update({ where: { id: other.id }, data: { fields: kept as Prisma.InputJsonValue, updated_at: new Date() } });
      recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: other.id, entityName: other.name, action: 'UPDATED', state: buildCollectionView(updated) });
    }
    for (const table of links.inside) recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: table.id, entityName: table.name, action: 'DELETED', state: null });
    for (const collection of links.insideCollections) recordVersion(tx, { projectId: project.id, entityType: 'COLLECTION', entityId: collection.id, entityName: collection.name, action: 'DELETED', state: null });
    await tx.databaseTable.deleteMany({ where: { project_id: project.id, database_id: id } });
    await tx.databaseCollection.deleteMany({ where: { project_id: project.id, database_id: id } });
    recordVersion(tx, { projectId: project.id, entityType: 'DATABASE', entityId: id, entityName: database.name, action: 'DELETED', state: null });
    await tx.database.delete({ where: { id } });
  });
  return ok(view);
}

/** Answers project/<key>/databases/...; who may access a database is a connection (connections area). */
export async function handleDatabases(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const [rows, counts, access] = await Promise.all([getDb().database.findMany({ where: { project_id: project.id }, orderBy: { name: 'asc' } }), readCounts(getDb(), project.id), readDatabaseAccess(project.id)]);
      return ok(rows.map((row) => buildDatabaseView(row, counts, access.get(row.id) ?? [])));
    }
    return method === 'POST' ? createDatabase(project, request) : null;
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findDatabase(project.id, id);
      return row ? ok(await readView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateDatabase(project, id, request);
    return method === 'DELETE' ? deleteDatabase(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') return (await findDatabase(project.id, id)) ? ok(await readCanDelete(project, id)) : notFound(NOT_FOUND);
  return null;
}
