import { randomUUID } from 'node:crypto';
import { collectEnumFieldIssues, detectInheritanceCycle, type EnumDefinition } from '@genara-io/model';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { isPredefinedType, PREDEFINED_TYPES } from '../../modeling/predefined';
import { enumKinds } from '../../modeling/enum-values';
import { dropLostFields } from '../../modeling/plugin-elements';
import { buildDataTypeView, buildEndpointView, buildFunctionView } from '../../modeling/views';
import { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { createDataTypeRequestSchema, updateDataTypeSchema, type DataTypeField } from '../../schemas/data-type';
import { created, notFound, ok, refused, type ApiRequest, type ApiResponse } from './respond';
import { cutElements } from './graph-support';
import { buildBlocked, buildCanDelete, checkDeletePlan, failure, findConnectionGroups, isCascade, validateBody, type CanDelete, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_DATA_TYPE_NOT_FOUND';
const ENDPOINT_COLUMNS = ['query_param_datatype_id', 'path_param_datatype_id', 'body_datatype_id', 'header_datatype_id', 'form_datatype_id'] as const;

type Tx = Prisma.TransactionClient;
type Declaration = { declarationStyle?: string; declaration?: { kind: 'builtin' | 'plugin'; style: string; pluginId?: string } };

const includeAll = { field: true, derivation: true } as const;

const findDataType = (projectId: string, id: string) => getDb().dataType.findFirst({ where: { id, project_id: projectId }, include: includeAll });

// Both request shapes; `declaration` wins over the bare style, which leaves the plugin column empty.
function readDeclarationColumns(input: Declaration): { declaration_style?: string; declaration_style_plugin?: string | null } {
  if (input.declaration) return { declaration_style: input.declaration.style, declaration_style_plugin: input.declaration.kind === 'plugin' ? (input.declaration.pluginId ?? null) : null };
  if (input.declarationStyle !== undefined) return { declaration_style: input.declarationStyle, declaration_style_plugin: null };
  return {};
}

// Undefined leaves the column alone on update; null or an empty object stores no constraints.
function readConstraintColumn(constraints: DataTypeField['constraints']): { constraints?: Prisma.InputJsonValue | typeof Prisma.DbNull } {
  if (constraints === undefined) return {};
  if (constraints === null || Object.keys(constraints).length === 0) return { constraints: Prisma.DbNull };
  return { constraints: constraints as Prisma.InputJsonValue };
}

// Undefined leaves the columns alone; null clears the enum and, with it, the subset.
function readEnumColumns(field: Pick<DataTypeField, 'enumId' | 'enumValues'>): { enum_id?: string | null; enum_values?: Prisma.InputJsonValue | typeof Prisma.DbNull } {
  return {
    ...(field.enumId !== undefined ? { enum_id: field.enumId } : {}),
    ...(field.enumValues !== undefined || field.enumId === null ? { enum_values: field.enumValues ? (field.enumValues as Prisma.InputJsonValue) : Prisma.DbNull } : {}),
  };
}

// A field names an enum and values that exist, on a type that fits the kind (the specification's own rule).
async function findBrokenEnumFields(projectId: string, fields: DataTypeField[]): Promise<ApiResponse | null> {
  const named = fields.filter((field) => field.enumId || field.enumValues);
  if (named.length === 0) return null;
  const rows = await getDb().enumDefinition.findMany({ where: { project_id: projectId }, select: { id: true, name: true, kind: true, members: true } });
  const enums = Object.fromEntries(rows.map((row) => [row.id, { name: row.name, kind: enumKinds.toValue(row.kind), members: row.members as EnumDefinition['members'] }]));
  const broken = named.filter(
    (field) =>
      collectEnumFieldIssues(
        { enumId: field.enumId ?? undefined, enumValues: field.enumValues ?? undefined, dataTypeId: field.typePlugin ? `${field.typePlugin}/${field.type}` : field.type.trim() },
        { enums },
      ).length > 0,
  );
  if (broken.length === 0) return null;
  return { status: 400, body: { statusCode: 400, code: 'ERR_FIELD_ENUM_INVALID', details: broken.map((field) => ({ field: field.name, code: 'ERR_FIELD_ENUM_INVALID' })) } };
}

type ResolvedType = { dataTypeId: string; isPredefinedDataType: boolean; dataTypePlugin: string | null };

// A vocabulary or plugin type is taken at face value; "not predefined" means the project's own type, even one named like a predefined one.
// The project's own type is named by its name or, as the platform takes it, by its id.
async function resolveFieldType(tx: Tx, projectId: string, field: DataTypeField): Promise<ResolvedType | null> {
  if (field.isPredefined || field.typePlugin) return { dataTypeId: field.type.trim().toUpperCase(), isPredefinedDataType: true, dataTypePlugin: field.typePlugin ?? null };
  const own = async (): Promise<ResolvedType | null> => {
    const row = await tx.dataType.findFirst({ where: { project_id: projectId, OR: [{ name: field.type }, { id: field.type }] }, select: { id: true } });
    return row ? { dataTypeId: row.id, isPredefinedDataType: false, dataTypePlugin: null } : null;
  };
  if (field.isPredefined === false) {
    const found = await own();
    if (found) return found;
  }
  const predefined = PREDEFINED_TYPES.find((name) => name === field.type.trim().toUpperCase());
  if (predefined) return { dataTypeId: predefined, isPredefinedDataType: true, dataTypePlugin: null };
  return own();
}

// The list replaces what is stored: fields not named go, the others are written by name; null means a refusal.
async function syncFields(tx: Tx, projectId: string, parentId: string, fields: DataTypeField[]): Promise<ApiResponse | null> {
  const resolved: { field: DataTypeField; type: ResolvedType }[] = [];
  for (const field of fields) {
    const type = await resolveFieldType(tx, projectId, field);
    if (!type) return failure(400, 'ERR_FIELD_TYPE_UNKNOWN');
    resolved.push({ field, type });
  }
  const ruleSetIds = [...new Set(fields.flatMap((field) => (field.ruleSetId ? [field.ruleSetId] : [])))];
  if (ruleSetIds.length > 0 && (await tx.ruleSet.count({ where: { project_id: projectId, id: { in: ruleSetIds } } })) !== ruleSetIds.length) return failure(400, 'ERR_RULE_SET_NOT_FOUND');
  await tx.field.deleteMany({ where: { parent_data_type_id: parentId, name: { notIn: fields.map((field) => field.name) } } });
  await dropLostFields(tx, projectId);
  const base = Date.now();
  for (const [index, { field, type }] of resolved.entries()) {
    const now = new Date();
    const data = {
      name: field.name,
      is_required: field.isRequired,
      ...(field.isNullable !== undefined ? { is_nullable: field.isNullable } : {}),
      is_array: field.isArray,
      ...(field.description !== undefined ? { description: field.description || null } : {}),
      ...readConstraintColumn(field.constraints),
      ...readEnumColumns(field),
      ...(field.ruleSetId !== undefined ? { rule_set_id: field.ruleSetId } : {}),
      data_type_id: type.dataTypeId,
      is_predefined_data_type: type.isPredefinedDataType,
      data_type_plugin: type.dataTypePlugin,
      updated_at: now,
    };
    // Creation stamps keep the order the form sent them in.
    await tx.field.upsert({
      where: { parent_data_type_id_name: { parent_data_type_id: parentId, name: field.name } },
      create: { id: randomUUID(), project_id: projectId, parent_data_type_id: parentId, ...data, created_at: new Date(base + index) },
      update: data,
    });
  }
  return null;
}

// Every base must be a type of this project, and none may lead back to the type itself.
async function findBaseProblem(projectId: string, dataTypeId: string | undefined, baseTypeIds: string[]): Promise<ApiResponse | null> {
  const db = getDb();
  if ((await db.dataType.count({ where: { project_id: projectId, id: { in: baseTypeIds } } })) !== new Set(baseTypeIds).size) return failure(400, 'ERR_DATA_TYPE_BASE_NOT_FOUND');
  if (!dataTypeId) return null;
  const rows = await db.derivation.findMany({ where: { project_id: projectId }, orderBy: { position: 'asc' }, select: { data_type_id: true, base_data_type_id: true } });
  const bases = new Map<string, string[]>();
  for (const row of rows) bases.set(row.data_type_id, [...(bases.get(row.data_type_id) ?? []), row.base_data_type_id]);
  return detectInheritanceCycle(dataTypeId, baseTypeIds, (id) => bases.get(id) ?? []) ? failure(400, 'ERR_DATA_TYPE_BASE_CYCLE') : null;
}

async function syncBases(tx: Tx, projectId: string, dataTypeId: string, baseTypeIds: string[]): Promise<void> {
  await tx.derivation.deleteMany({ where: { project_id: projectId, data_type_id: dataTypeId } });
  const unique = [...new Set(baseTypeIds)];
  if (unique.length === 0) return;
  const now = new Date();
  await tx.derivation.createMany({
    data: unique.map((base, position) => ({ id: randomUUID(), project_id: projectId, data_type_id: dataTypeId, base_data_type_id: base, position, created_at: now, updated_at: now })),
  });
}

// A name is free in the project and not one of the predefined types.
async function findNameProblem(projectId: string, name: string, exceptId?: string): Promise<ApiResponse | null> {
  const clash = await getDb().dataType.findFirst({ where: { project_id: projectId, name, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (clash) return failure(409, 'ERR_DATA_TYPE_NAME_EXISTS');
  return isPredefinedType(name.toUpperCase()) ? failure(400, 'ERR_DATA_TYPE_NAME_RESERVED') : null;
}

async function listDataTypes(project: ProjectRow): Promise<ApiResponse> {
  const rows = await getDb().dataType.findMany({ where: { project_id: project.id }, include: includeAll, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildDataTypeView));
}

// For each data type the names of what uses it: services through their endpoints, types through their fields or their base, events through their payload, functions through what they take and give.
async function readReferences(project: ProjectRow): Promise<ApiResponse> {
  const db = getDb();
  const [types, endpoints, fields, events, derivations, functions] = await Promise.all([
    db.dataType.findMany({ where: { project_id: project.id }, select: { id: true } }),
    db.endpoint.findMany({ where: { project_id: project.id }, include: { service: { select: { name: true } }, endpoint_response_association: { select: { data_type_id: true } } } }),
    db.field.findMany({ where: { project_id: project.id }, select: { data_type_id: true, parent_data_type_id: true, data_type: { select: { name: true } } } }),
    db.event.findMany({ where: { project_id: project.id }, select: { name: true, payload_data_type_id: true } }),
    db.derivation.findMany({ where: { project_id: project.id }, select: { base_data_type_id: true, data_type: { select: { name: true } } } }),
    db.serviceFunction.findMany({ where: { project_id: project.id }, select: { name: true, input_data_type_id: true, output_data_type_id: true } }),
  ]);
  const usage: Record<string, Set<string>> = {};
  for (const endpoint of endpoints) {
    const ids = [...ENDPOINT_COLUMNS.map((column) => endpoint[column]), ...endpoint.endpoint_response_association.map((row) => row.data_type_id)];
    for (const id of ids) if (id) (usage[id] ??= new Set()).add(endpoint.service.name);
  }
  for (const field of fields) {
    if (field.parent_data_type_id !== field.data_type_id) (usage[field.data_type_id] ??= new Set()).add(field.data_type.name);
  }
  for (const event of events) (usage[event.payload_data_type_id] ??= new Set()).add(event.name);
  for (const derivation of derivations) (usage[derivation.base_data_type_id] ??= new Set()).add(derivation.data_type.name);
  for (const row of functions) for (const id of [row.input_data_type_id, row.output_data_type_id]) if (id) (usage[id] ??= new Set()).add(row.name);
  // Only the project's own types have an id; a predefined one goes by its name and is used everywhere.
  const own = new Set(types.map((row) => row.id));
  return ok(Object.entries(usage).filter(([id]) => own.has(id)).map(([id, names]) => ({ dataTypeId: id, usedBy: [...names] })));
}

async function createDataType(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createDataTypeRequestSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const problem = (await findNameProblem(project.id, input.name)) ?? (await findBrokenEnumFields(project.id, input.fields ?? [])) ?? (input.baseTypeIds?.length ? await findBaseProblem(project.id, undefined, input.baseTypeIds) : null);
  if (problem) return problem;
  const id = randomUUID();
  const now = new Date();
  const outcome = await transact(async (tx) => {
    await tx.dataType.create({ data: { id, project_id: project.id, name: input.name, description: input.description || null, ...readDeclarationColumns(input), created_at: now, updated_at: now } });
    const refusal = await syncFields(tx, project.id, id, input.fields ?? []);
    if (refusal) throw new Refusal(refusal);
    if (input.baseTypeIds?.length) await syncBases(tx, project.id, id, input.baseTypeIds);
    const saved = await tx.dataType.findUniqueOrThrow({ where: { id }, include: includeAll });
    recordVersion(tx, { projectId: project.id, entityType: 'DATA_TYPE', entityId: id, entityName: saved.name, action: 'CREATED', state: buildDataTypeView(saved) });
    return saved;
  }).catch((error: unknown) => (error instanceof Refusal ? error.response : Promise.reject(error)));
  return 'status' in outcome ? outcome : created(buildDataTypeView(outcome));
}

// Rolls a transaction back with the answer to give.
class Refusal extends Error {
  constructor(readonly response: ApiResponse) {
    super('refused');
  }
}

async function updateDataType(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  if (!(await findDataType(project.id, id))) return notFound(NOT_FOUND);
  const parsed = validateBody(updateDataTypeSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const problem =
    (input.name !== undefined ? await findNameProblem(project.id, input.name, id) : null) ??
    (await findBrokenEnumFields(project.id, input.fields ?? [])) ??
    (input.baseTypeIds !== undefined ? await findBaseProblem(project.id, id, input.baseTypeIds) : null);
  if (problem) return problem;
  const outcome = await transact(async (tx) => {
    await tx.dataType.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...readDeclarationColumns(input),
        updated_at: new Date(),
      },
    });
    if (input.fields !== undefined) {
      const refusal = await syncFields(tx, project.id, id, input.fields);
      if (refusal) throw new Refusal(refusal);
    }
    if (input.baseTypeIds !== undefined) await syncBases(tx, project.id, id, input.baseTypeIds);
    const saved = await tx.dataType.findUniqueOrThrow({ where: { id }, include: includeAll });
    recordVersion(tx, { projectId: project.id, entityType: 'DATA_TYPE', entityId: id, entityName: saved.name, action: 'UPDATED', state: buildDataTypeView(saved) });
    return saved;
  }).catch((error: unknown) => (error instanceof Refusal ? error.response : Promise.reject(error)));
  return 'status' in outcome ? outcome : ok(buildDataTypeView(outcome));
}

const findFunctionsUsing = (db: Tx, projectId: string, id: string) =>
  db.serviceFunction.findMany({ where: { project_id: projectId, OR: [{ input_data_type_id: id }, { output_data_type_id: id }] }, orderBy: { created_at: 'asc' } });

// Covers every key that can point at a data type; a type's own bases do not block it, its derivation rows go with it.
async function readCanDelete(project: ProjectRow, id: string): Promise<CanDelete> {
  const db = getDb();
  const [fields, endpoints, events, responses, derived, functions] = await Promise.all([
    db.field.findMany({ where: { project_id: project.id, data_type_id: id, is_predefined_data_type: false, parent_data_type_id: { not: id } }, select: { id: true, name: true, data_type: { select: { name: true } } } }),
    db.endpoint.findMany({ where: { project_id: project.id, OR: ENDPOINT_COLUMNS.map((column) => ({ [column]: id })) }, select: { id: true, name: true, method: true, path: true } }),
    db.event.findMany({ where: { project_id: project.id, payload_data_type_id: id }, select: { id: true, name: true } }),
    db.endpointResponseAssociation.findMany({ where: { project_id: project.id, data_type_id: id }, select: { endpoint: { select: { id: true, name: true, method: true, path: true } } } }),
    db.derivation.findMany({ where: { project_id: project.id, base_data_type_id: id }, select: { data_type: { select: { id: true, name: true } } } }),
    findFunctionsUsing(db, project.id, id),
  ]);
  const connected = await findConnectionGroups(project.id, events.map((event) => event.id));
  const describeEndpoint = (row: { name: string; method: string; path: string }) => `${row.method} ${row.path} (${row.name})`;
  return buildCanDelete([
    { type: 'field', label: 'Fields', items: fields.map((row) => ({ id: row.id, label: `${row.data_type.name}.${row.name}` })) },
    { type: 'endpoint', label: 'Endpoints', items: endpoints.map((row) => ({ id: row.id, label: describeEndpoint(row) })) },
    { type: 'event', label: 'Events', items: events.map((row) => ({ id: row.id, label: row.name })) },
    { type: 'endpoint-response', label: 'Endpoint responses', items: responses.map((row) => ({ id: row.endpoint.id, label: describeEndpoint(row.endpoint) })) },
    { type: 'derived-data-type', label: 'Data types derived from this one', items: derived.map((row) => ({ id: row.data_type.id, label: row.data_type.name })) },
    { type: 'function', label: 'Functions', items: functions.map((row) => ({ id: row.id, label: row.name })) },
    ...connected,
  ]);
}

// Cuts every reference, then deletes the type: events with this payload go, fields of other types and the links of endpoints and functions are cut, each change written to the history.
async function deleteCuttingReferences(projectId: string, id: string, name: string): Promise<void> {
  await transact(async (tx) => {
    const events = await tx.event.findMany({ where: { project_id: projectId, payload_data_type_id: id }, select: { id: true, name: true } });
    await cutElements(tx, projectId, events.map((event) => event.id));
    for (const event of events) recordVersion(tx, { projectId, entityType: 'EVENT', entityId: event.id, entityName: event.name, action: 'DELETED', state: null });
    await tx.event.deleteMany({ where: { project_id: projectId, payload_data_type_id: id } });

    for (const fn of await findFunctionsUsing(tx, projectId, id)) {
      const saved = await tx.serviceFunction.update({
        where: { id: fn.id },
        data: { ...(fn.input_data_type_id === id ? { input_data_type_id: null } : {}), ...(fn.output_data_type_id === id ? { output_data_type_id: null } : {}), updated_at: new Date() },
      });
      recordVersion(tx, { projectId, entityType: 'FUNCTION', entityId: fn.id, entityName: fn.name, action: 'UPDATED', state: buildFunctionView(saved) });
    }

    const cutFields = await tx.field.findMany({ where: { project_id: projectId, data_type_id: id, parent_data_type_id: { not: id } }, select: { parent_data_type_id: true } });
    await tx.field.deleteMany({ where: { project_id: projectId, data_type_id: id, parent_data_type_id: { not: id } } });

    const pointing = await tx.endpoint.findMany({ where: { project_id: projectId, OR: ENDPOINT_COLUMNS.map((column) => ({ [column]: id })) }, select: { id: true } });
    const answering = await tx.endpointResponseAssociation.findMany({ where: { project_id: projectId, data_type_id: id }, select: { endpoint_id: true } });
    for (const column of ENDPOINT_COLUMNS) await tx.endpoint.updateMany({ where: { project_id: projectId, [column]: id }, data: { [column]: null } });
    await tx.endpointResponseAssociation.deleteMany({ where: { project_id: projectId, data_type_id: id } });

    for (const endpointId of new Set([...pointing.map((row) => row.id), ...answering.map((row) => row.endpoint_id)])) {
      const saved = await tx.endpoint.findUniqueOrThrow({ where: { id: endpointId }, include: { endpoint_response_association: true } });
      recordVersion(tx, { projectId, entityType: 'ENDPOINT', entityId: endpointId, entityName: saved.name, action: 'UPDATED', state: buildEndpointView(saved) });
    }
    for (const parentId of new Set(cutFields.map((row) => row.parent_data_type_id))) {
      const saved = await tx.dataType.findUniqueOrThrow({ where: { id: parentId }, include: includeAll });
      recordVersion(tx, { projectId, entityType: 'DATA_TYPE', entityId: parentId, entityName: saved.name, action: 'UPDATED', state: buildDataTypeView(saved) });
    }
    recordVersion(tx, { projectId, entityType: 'DATA_TYPE', entityId: id, entityName: name, action: 'DELETED', state: null });
    await tx.dataType.delete({ where: { id } });
    await dropLostFields(tx, projectId);
  });
}

async function deleteDataType(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const type = await findDataType(project.id, id);
  if (!type) return notFound(NOT_FOUND);
  const check = await readCanDelete(project, id);
  if (!check.canDelete) {
    if (!isCascade(request)) return buildBlocked('ERR_DATA_TYPE_IN_USE', check);
    const planError = checkDeletePlan(check, request.query.get('plan'));
    if (planError) return planError;
  }
  await deleteCuttingReferences(project.id, id, type.name);
  return ok({ success: true });
}

/** Answers `data-types/...`; null when the path is one no module answers yet. */
export async function handleDataTypes(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, action] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listDataTypes(project);
    if (method === 'POST') return createDataType(project, request);
    return null;
  }
  if (id === 'references') return method === 'GET' ? readReferences(project) : null;
  if (!action) {
    if (method === 'GET') {
      const row = await findDataType(project.id, id);
      return row ? ok(buildDataTypeView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateDataType(project, id, request);
    if (method === 'DELETE') return deleteDataType(project, id, request);
    return null;
  }
  if (!(await findDataType(project.id, id))) return notFound(NOT_FOUND);
  if (action === 'can-delete' && method === 'GET') return ok(await readCanDelete(project, id));
  return null;
}
