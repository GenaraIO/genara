import { randomUUID } from 'node:crypto';
import { getDb } from '../db';
import { recordVersion, transact } from '../history';
import { dropLostFields } from './plugin-elements';
import { ModelingError } from './errors';
import { buildDataTypeView } from './views';
import { isPredefinedType, PREDEFINED_TYPES } from './predefined';

const NAME_MAX = 100;

// A type name: starts with a letter, then letters, digits or underscores (it becomes a class name).
const TYPE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

// A field line: name, colon, type, then optional marks: [] array, ? nullable, ! required.
const FIELD_LINE = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*([A-Za-z][A-Za-z0-9_]*)(\[\])?([?!])?$/;

export type FieldInput = { name: string; typeName: string; isArray: boolean; isNullable: boolean; isRequired: boolean };

/** One field per line, `title: STRING!`, `tags: STRING[]`, `owner: Person?`; blank lines are skipped. */
export function parseFieldLines(text: string): FieldInput[] {
  const fields: FieldInput[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const match = FIELD_LINE.exec(line);
    if (!match) throw new ModelingError(`Field "${line}" does not read like name: Type, with [] for a list, ? for nullable, ! for required.`);
    const [, name, typeName, list, mark] = match;
    if (fields.some((field) => field.name === name)) throw new ModelingError(`Field "${name}" appears twice.`);
    fields.push({ name: name!, typeName: typeName!, isArray: list === '[]', isNullable: mark === '?', isRequired: mark === '!' });
  }
  return fields;
}

export type NewDataType = { name: string; description?: string; fields?: FieldInput[] };

async function assertProject(projectId: string): Promise<void> {
  if (!(await getDb().project.findFirst({ where: { id: projectId, deleted_at: null }, select: { id: true } }))) throw new ModelingError('Project not found.');
}

export async function createDataType(projectId: string, input: NewDataType) {
  const name = input.name.trim();
  if (!TYPE_NAME.test(name) || name.length > NAME_MAX) throw new ModelingError(`The name starts with a letter, has letters, digits and underscores, and at most ${NAME_MAX} characters.`);
  if (isPredefinedType(name.toUpperCase())) throw new ModelingError(`${name} is a predefined type (${PREDEFINED_TYPES.join(', ')}).`);
  await assertProject(projectId);
  const db = getDb();
  if (await db.dataType.findFirst({ where: { project_id: projectId, name }, select: { id: true } })) throw new ModelingError('A data type with this name exists.');

  const others = await db.dataType.findMany({ where: { project_id: projectId }, select: { id: true, name: true } });
  const idByName = new Map(others.map((row) => [row.name, row.id]));
  const now = new Date();
  const typeId = randomUUID();
  const fields = (input.fields ?? []).map((field) => {
    const predefined = isPredefinedType(field.typeName);
    const referenced = field.typeName === name ? typeId : idByName.get(field.typeName);
    if (!predefined && !referenced) throw new ModelingError(`Field "${field.name}": no data type called ${field.typeName}.`);
    return {
      id: randomUUID(), project_id: projectId, parent_data_type_id: typeId, name: field.name,
      data_type_id: predefined ? field.typeName : referenced!, is_predefined_data_type: predefined,
      is_required: field.isRequired, is_nullable: field.isNullable, is_array: field.isArray, created_at: now, updated_at: now,
    };
  });
  const row = { id: typeId, project_id: projectId, name, description: input.description?.trim() || null, created_at: now, updated_at: now };
  return transact(async (tx) => {
    const created = await tx.dataType.create({ data: row });
    if (fields.length > 0) await tx.field.createMany({ data: fields });
    const saved = await tx.dataType.findUniqueOrThrow({ where: { id: typeId }, include: { field: true, derivation: true } });
    recordVersion(tx, { projectId, entityType: 'DATA_TYPE', entityId: typeId, entityName: name, action: 'CREATED', state: buildDataTypeView(saved) });
    return created;
  });
}

/** What still points at a data type; deleting it is refused while any of this exists. */
export async function findDataTypeReferences(projectId: string, id: string): Promise<string[]> {
  const db = getDb();
  const [endpoints, responses, fields, events] = await Promise.all([
    db.endpoint.findMany({
      where: { project_id: projectId, OR: ['query_param_datatype_id', 'path_param_datatype_id', 'body_datatype_id', 'header_datatype_id', 'form_datatype_id'].map((column) => ({ [column]: id })) },
      select: { name: true },
    }),
    db.endpointResponseAssociation.findMany({ where: { project_id: projectId, data_type_id: id }, include: { endpoint: { select: { name: true } } } }),
    db.field.findMany({ where: { project_id: projectId, data_type_id: id, is_predefined_data_type: false, parent_data_type_id: { not: id } }, include: { data_type: { select: { name: true } } } }),
    db.event.findMany({ where: { project_id: projectId, payload_data_type_id: id }, select: { name: true } }),
  ]);
  return [
    ...endpoints.map((row) => `endpoint ${row.name}`),
    ...responses.map((row) => `response of endpoint ${row.endpoint.name}`),
    ...fields.map((row) => `field ${row.name} of ${row.data_type.name}`),
    ...events.map((row) => `event ${row.name}`),
  ];
}

export async function deleteDataType(projectId: string, id: string) {
  const db = getDb();
  const type = await db.dataType.findFirst({ where: { id, project_id: projectId }, include: { field: true } });
  if (!type) throw new ModelingError('Data type not found.');
  const references = await findDataTypeReferences(projectId, id);
  if (references.length > 0) throw new ModelingError(`Still in use by ${references.join(', ')}.`);
  await transact(async (tx) => {
    recordVersion(tx, { projectId, entityType: 'DATA_TYPE', entityId: id, entityName: type.name, action: 'DELETED', state: null });
    await tx.dataType.delete({ where: { id } });
    await dropLostFields(tx, projectId);
  });
  return type;
}

export const readDataType = (projectId: string, id: string) => getDb().dataType.findFirst({ where: { id, project_id: projectId }, include: { field: { orderBy: { name: 'asc' } } } });
