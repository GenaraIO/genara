import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { tableIssues, type DatabaseEngine, type DatabaseKind, type EnumDefinition, type Table } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { listDesignHints } from '../../modeling/design-hints';
import { hasTableReference } from '../../modeling/collections';
import { databaseKinds, enumKinds } from '../../modeling/enum-values';
import { buildTableView } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { columnSchema, foreignKeySchema, indexSchema, tableDesignDraftSchema } from '../../schemas/table';
import { created, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_TABLE_NOT_FOUND';
const INVALID = 'ERR_TABLE_INVALID';

type Tx = Prisma.TransactionClient;
type Column = Table['columns'][number];
type GivenColumn = Omit<Column, 'description'> & { description?: string | null };

// A PostgreSQL identifier as the output quotes it: a letter or underscore first, then letters, digits, underscores; 63 at most.
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
// A column id: letters, digits, dashes and underscores, 1-100 characters, as every id of the specification.
const COLUMN_ID_PATTERN = /^[a-zA-Z0-9\-_]{1,100}$/;

const identifier = z.string({ error: INVALID }).trim().regex(IDENTIFIER_PATTERN, INVALID);
const description = z.string({ error: INVALID }).trim().max(500, INVALID).nullable().optional();
const column = columnSchema.extend({
  id: z.string({ error: INVALID }).trim().regex(COLUMN_ID_PATTERN, INVALID),
  name: identifier,
  description,
});
const body = {
  name: identifier,
  description,
  columns: z.array(column, { error: INVALID }).min(1, INVALID).max(200, INVALID),
  foreignKeys: z.array(foreignKeySchema, { error: INVALID }).max(100, INVALID),
  indexes: z.array(indexSchema, { error: INVALID }).max(64, INVALID).optional(),
};
// A new table without foreign keys has none; a replace that leaves them out keeps them, so only create defaults.
const createTableSchema = z.object({ databaseId: z.string({ error: 'ERR_DATABASE_NOT_FOUND' }).trim().min(1), ...body, foreignKeys: body.foreignKeys.default([]) });
const replaceTableSchema = z.object(body).partial();

const findTable = (projectId: string, id: string) => getDb().databaseTable.findFirst({ where: { id, project_id: projectId } });

// A null description is dropped; a column that leaves it out keeps the description of the stored column with the same id.
function mergeColumns(stored: Table['columns'], given: GivenColumn[]): Table['columns'] {
  const byId = new Map(stored.map((each) => [each.id, each]));
  return given.map(({ description: text, ...rest }) => {
    const kept = text === undefined ? byId.get(rest.id)?.description : (text ?? undefined);
    return kept === undefined ? rest : { ...rest, description: kept };
  });
}

type Shape = Pick<Table, 'databaseId' | 'name' | 'columns' | 'foreignKeys' | 'indexes'>;

/** The specification's own rules (tableIssues), so a table that would fail at export is never stored; null when it holds. */
export async function checkTableShape(db: Pick<Tx, 'database' | 'databaseTable' | 'enumDefinition'>, projectId: string, shape: Shape, ownId: string): Promise<ApiResponse | null> {
  const [databases, rows, enumRows] = await Promise.all([
    db.database.findMany({ where: { project_id: projectId }, select: { id: true, engine: true, kind: true } }),
    db.databaseTable.findMany({ where: { project_id: projectId, id: { not: ownId } } }),
    db.enumDefinition.findMany({ where: { project_id: projectId }, select: { id: true, name: true, kind: true, members: true } }),
  ]);
  const issues = tableIssues(ownId, shape as Table, {
    databases: Object.fromEntries(databases.map((row) => [row.id, { engine: row.engine as DatabaseEngine, kind: databaseKinds.toValue(row.kind) }])),
    tables: Object.fromEntries(rows.map((row) => [row.id, buildTableView(row) as unknown as Table])),
    enums: Object.fromEntries(enumRows.map((row) => [row.id, { name: row.name, kind: enumKinds.toValue(row.kind), members: row.members as EnumDefinition['members'] }])),
  });
  if (issues.length === 0) return null;
  if (issues.some(([path]) => path[0] === 'name')) return failure(409, 'ERR_TABLE_NAME_TAKEN');
  if (issues.some(([path]) => path.includes('targetTableId'))) return notFound(NOT_FOUND);
  // The reason is the specification's own sentence, so a caller without the editor knows what to change.
  return { status: 400, body: { statusCode: 400, code: INVALID, details: issues.map(([path, reason]) => ({ field: path.join('.'), code: INVALID, params: { reason } })) } };
}

async function createTable(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createTableSchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  if (!(await db.database.findFirst({ where: { id: input.databaseId, project_id: project.id }, select: { id: true } }))) return notFound('ERR_DATABASE_NOT_FOUND');
  const columns = mergeColumns([], input.columns);
  const invalid = await checkTableShape(db, project.id, { databaseId: input.databaseId, name: input.name, columns, foreignKeys: input.foreignKeys as Table['foreignKeys'], indexes: input.indexes as Table['indexes'] }, 'new');
  if (invalid) return invalid;
  const now = new Date();
  const row = await transact(async (tx) => {
    const made = await tx.databaseTable.create({
      data: {
        id: randomUUID(), project_id: project.id, database_id: input.databaseId, name: input.name, description: input.description || null,
        columns: columns as Prisma.InputJsonValue, foreign_keys: input.foreignKeys as Prisma.InputJsonValue, indexes: (input.indexes ?? []) as Prisma.InputJsonValue,
        created_at: now, updated_at: now,
      },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: made.id, entityName: made.name, action: 'CREATED', state: buildTableView(made) });
    return made;
  });
  return created(buildTableView(row));
}

async function replaceTable(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(replaceTableSchema, request.body, INVALID);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  const row = await findTable(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  const current = buildTableView(row);
  // A field the body leaves out keeps its stored value; description null clears it.
  const next = {
    name: input.name ?? current.name,
    description: input.description === undefined ? current.description : input.description,
    columns: input.columns ? mergeColumns(current.columns as Table['columns'], input.columns) : (current.columns as Table['columns']),
    foreignKeys: (input.foreignKeys ?? current.foreignKeys) as Table['foreignKeys'],
    indexes: (input.indexes ?? current.indexes ?? []) as NonNullable<Table['indexes']>,
  };
  // Checked even when the body leaves them out: dropping a column an index names must fail here.
  const invalid = await checkTableShape(db, project.id, { ...next, databaseId: current.databaseId }, id);
  if (invalid) return invalid;
  const saved = await transact(async (tx) => {
    const updated = await tx.databaseTable.update({
      where: { id },
      data: {
        name: next.name, description: next.description || null, columns: next.columns as Prisma.InputJsonValue,
        foreign_keys: next.foreignKeys as Prisma.InputJsonValue, indexes: next.indexes as Prisma.InputJsonValue, updated_at: new Date(),
      },
    });
    recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: id, entityName: updated.name, action: 'UPDATED', state: buildTableView(updated) });
    return updated;
  });
  return ok(buildTableView(saved));
}

const buildReferencingGroup = (referencing: { id: string; name: string }[]) => ({
  type: 'foreign-key',
  label: 'Tables with a foreign key to it',
  items: referencing.map((other) => ({ id: other.id, label: other.name })),
});

// Another table's foreign key blocks; the database and the enums its columns use stay.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete | null> {
  const db = getDb();
  const row = await findTable(project.id, id);
  if (!row) return null;
  const enumIds = [...new Set((row.columns as Table['columns']).flatMap((each) => (each.enumId ? [each.enumId] : [])))];
  const [others, database, enums] = await Promise.all([
    db.databaseTable.findMany({ where: { project_id: project.id, id: { not: id } }, select: { id: true, name: true, foreign_keys: true } }),
    db.database.findUnique({ where: { id: row.database_id }, select: { id: true, name: true } }),
    enumIds.length > 0 ? db.enumDefinition.findMany({ where: { project_id: project.id, id: { in: enumIds } }, select: { id: true, name: true } }) : [],
  ]);
  const referencing = others.filter((other) => hasTableReference(other.foreign_keys as Table['foreignKeys'], new Set([id])));
  return buildCanDelete(
    [buildReferencingGroup(referencing)],
    [
      { type: 'database', label: 'Database', items: database ? [{ id: database.id, label: database.name }] : [] },
      { type: 'enum', label: 'Enums its columns use', items: enums.map((each) => ({ id: each.id, label: each.name })) },
    ],
  );
}

// With cascade the foreign keys of other tables that point here are cut instead of refusing; those tables stay.
async function deleteTable(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const row = await findTable(project.id, id);
  const check = await readCanDelete(project, id);
  if (!row || !check) return notFound(NOT_FOUND);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_TABLE_REFERENCED', check);
    const refused = checkDeletePlan(check, request.query.get('plan'));
    if (refused) return refused;
  }
  const view = buildTableView(row);
  await transact(async (tx) => {
    const others = await tx.databaseTable.findMany({ where: { project_id: project.id, id: { not: id } } });
    for (const other of others.filter((each) => hasTableReference(each.foreign_keys as Table['foreignKeys'], new Set([id])))) {
      const kept = (other.foreign_keys as Table['foreignKeys']).filter((key) => key.targetTableId !== id);
      const updated = await tx.databaseTable.update({ where: { id: other.id }, data: { foreign_keys: kept as Prisma.InputJsonValue, updated_at: new Date() } });
      recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: other.id, entityName: other.name, action: 'UPDATED', state: buildTableView(updated) });
    }
    recordVersion(tx, { projectId: project.id, entityType: 'TABLE', entityId: id, entityName: row.name, action: 'DELETED', state: null });
    await tx.databaseTable.delete({ where: { id } });
  });
  return ok(view);
}

async function readDesignHints(project: ProjectRow, draft?: z.infer<typeof tableDesignDraftSchema>): Promise<ApiResponse> {
  const db = getDb();
  const own = draft ? { ...draft, id: draft.id ?? 'draft' } : null;
  const [rows, enums] = await Promise.all([
    db.databaseTable.findMany({ where: { project_id: project.id, ...(own ? { id: { not: own.id } } : {}) }, orderBy: { created_at: 'asc' } }),
    db.enumDefinition.findMany({ where: { project_id: project.id }, select: { id: true, name: true, kind: true } }),
  ]);
  const tables = rows.map(buildTableView);
  const hints = listDesignHints(own ? [...tables, own] : tables, enums.map((row) => ({ id: row.id, name: row.name, kind: enumKinds.toValue(row.kind) })));
  return ok(own ? hints.filter((hint) => hint.tableId === own.id) : hints);
}

/** Answers project/<key>/tables/...: the tables of the relational databases, with columns, keys and indexes. */
export async function handleTables(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') {
      const rows = await getDb().databaseTable.findMany({ where: { project_id: project.id }, orderBy: { created_at: 'asc' } });
      return ok(rows.map(buildTableView));
    }
    return method === 'POST' ? createTable(project, request) : null;
  }
  if (id === 'design-hints') {
    if (method === 'GET') return readDesignHints(project);
    if (method !== 'POST') return null;
    const parsed = validateBody(tableDesignDraftSchema, request.body, INVALID);
    return 'response' in parsed ? parsed.response : readDesignHints(project, parsed.value);
  }
  if (!nested) {
    if (method === 'GET') {
      const row = await findTable(project.id, id);
      return row ? ok(buildTableView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PUT' || method === 'PATCH') return replaceTable(project, id, request);
    return method === 'DELETE' ? deleteTable(project, id, request) : null;
  }
  if (nested === 'can-delete' && method === 'GET') {
    const check = await readCanDelete(project, id);
    return check ? ok(check) : notFound(NOT_FOUND);
  }
  return null;
}
