import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { ensureStateDir } from '../config';
import { getDb } from '../db';
import { pickFreeSlug } from '../projects';
import { assertFolderFree } from '../project-folder';

// The way back from a specification to the tables: `genara init --from-spec`. The ids stay, so plugin installations,
// workflows and a folder's .genara/project.json keep pointing at the same things. What the export derives is not stored:
// predefined data types, inherited field copies, and access entries other than roles and AUTHENTICATED.

export class SpecImportError extends Error {
  constructor(
    readonly code: 'ERR_PROJECT_EXISTS' | 'ERR_SPEC_INVALID',
    message: string,
  ) {
    super(message);
  }
}

type Spec = ProjectSpecification;
type Row = { id?: string; createdAt?: unknown; updatedAt?: unknown };

const json = (value: unknown, fallback: unknown): never => (value ?? fallback) as never;
const values = <T>(record: Record<string, T> | undefined): T[] => Object.values(record ?? {});

export type ImportOptions = { folder: string; name?: string; slug?: string; projectId?: string; now?: Date };

/** Creates a local project from a specification, with every element under its own id, and the folder's pointer file. */
export async function importProjectSpecification(spec: Spec, options: ImportOptions): Promise<{ id: string; name: string; slug: string; folder: string }> {
  const db = getDb();
  const now = options.now ?? new Date();
  const id = options.projectId ?? spec.id;
  if (!id) throw new SpecImportError('ERR_SPEC_INVALID', 'the specification has no project id');
  if (await db.project.findUnique({ where: { id } })) throw new SpecImportError('ERR_PROJECT_EXISTS', `a local project with the id ${id} exists already`);
  const folder = resolve(options.folder);
  // The folder may already be this project's (genara run left it there), never another's.
  assertFolderFree(folder, id);
  const name = options.name ?? spec.name;
  const slug = options.slug ?? (await pickFreeSlug(spec.slug || name));
  const stamp = (row: Row) => ({
    id: row.id!,
    project_id: id,
    created_at: row.createdAt ? new Date(String(row.createdAt)) : now,
    updated_at: row.updatedAt ? new Date(String(row.updatedAt)) : now,
  });

  const dataTypes = values(spec.dataTypes).filter((dataType) => !(dataType as { isPredefined?: boolean }).isPredefined);
  const own = new Set(dataTypes.map((dataType) => dataType.id));
  // An inherited field is the export's copy of a base type's field; the derivation brings it back.
  const fields = values(spec.fields).filter((field) => !field.inheritedFrom && own.has(field.parentDataTypeId));
  // Per endpoint: the allowed roles, and the AUTHENTICATED entry if there is one.
  const access = new Map<string, { roles: string[]; authenticated: boolean | null }>();
  for (const entry of values(spec.accessControlAllowList)) {
    const slot = access.get(entry.endpointId) ?? { roles: [], authenticated: null };
    if (entry.actorType === 'ROLE' && entry.allowed) slot.roles.push(entry.actorRef);
    else if (entry.actorType === 'AUTHENTICATED' && slot.authenticated === null) slot.authenticated = entry.allowed;
    access.set(entry.endpointId, slot);
  }

  await db.$transaction(async (tx) => {
    await tx.project.create({ data: { id, name, slug, description: spec.description || null, folder_path: folder, created_at: now, updated_at: now } });
    if (dataTypes.length) await tx.dataType.createMany({ data: dataTypes.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, declaration_style: row.declarationStyle ?? null, declaration_style_plugin: row.declarationStylePlugin ?? null })) });
    const derivations = values(spec.derivations);
    if (derivations.length) await tx.derivation.createMany({ data: derivations.map((row) => ({ ...stamp(row), data_type_id: row.dataTypeId, base_data_type_id: row.baseDataTypeId, position: row.position ?? 0 })) });
    const ruleSets = values(spec.ruleSets);
    if (ruleSets.length) await tx.ruleSet.createMany({ data: ruleSets.map((row) => ({ ...stamp(row), name: row.name, field_type: row.fieldType, description: row.description ?? null, constraints: json(row.constraints, {}), suggest_for: json(row.suggestFor, []) })) });
    const enums = values(spec.enums);
    if (enums.length) await tx.enumDefinition.createMany({ data: enums.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null, kind: row.kind, members: json(row.members, []) })) });
    if (fields.length)
      await tx.field.createMany({
        data: fields.map((row) => ({
          ...stamp(row),
          parent_data_type_id: row.parentDataTypeId,
          data_type_id: row.dataTypeId,
          is_predefined_data_type: !own.has(row.dataTypeId),
          name: row.name,
          description: row.description || null,
          is_required: row.isRequired,
          is_nullable: row.isNullable === true,
          is_array: row.isArray === true,
          constraints: json(row.constraints, null),
          enum_id: row.enumId ?? null,
          enum_values: json(row.enumValues, null),
          rule_set_id: row.ruleSetId ?? null,
        })),
      });
    const services = values(spec.services);
    if (services.length) await tx.service.createMany({ data: services.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, base_url: row.baseUrl ?? null })) });
    const endpoints = values(spec.endpoints);
    if (endpoints.length)
      await tx.endpoint.createMany({
        data: endpoints.map((row) => ({
          ...stamp(row),
          service_id: row.serviceId,
          name: row.name,
          method: row.method,
          path: row.path,
          description: row.description || null,
          query_param_datatype_id: row.queryParamDatatypeId ?? null,
          path_param_datatype_id: row.pathParamDatatypeId ?? null,
          body_datatype_id: row.bodyDatatypeId ?? null,
          header_datatype_id: row.headerDatatypeId ?? null,
          form_datatype_id: row.formDatatypeId ?? null,
          allowed_roles: json([...(access.get(row.id!)?.roles ?? [])].sort(), []),
          authenticated_access: access.get(row.id!)?.authenticated ?? null,
        })),
      });
    const responses = values(spec.endpointResponseDataTypeAssociations);
    if (responses.length) await tx.endpointResponseAssociation.createMany({ data: responses.map((row) => ({ ...stamp(row), http_status_code: row.httpStatusCode, endpoint_id: row.endpointId, data_type_id: row.dataTypeId ?? null, is_array: row.isArray === true })) });
    const events = values(spec.events);
    if (events.length) await tx.event.createMany({ data: events.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, payload_data_type_id: row.payloadDataTypeId })) });
    const databases = values(spec.databases);
    if (databases.length) await tx.database.createMany({ data: databases.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null, engine: row.engine ?? 'postgresql', kind: row.kind ?? 'relational', validation: row.validation ?? null })) });
    const tables = values(spec.tables);
    if (tables.length) await tx.databaseTable.createMany({ data: tables.map((row) => ({ ...stamp(row), database_id: row.databaseId, name: row.name, description: row.description ?? null, columns: json(row.columns, []), foreign_keys: json(row.foreignKeys, []), indexes: json(row.indexes, []) })) });
    const collections = values(spec.collections);
    if (collections.length) await tx.databaseCollection.createMany({ data: collections.map((row) => ({ ...stamp(row), database_id: row.databaseId, name: row.name, description: row.description ?? null, data_type_id: row.dataTypeId ?? null, timestamps: row.timestamps ?? true, fields: json(row.fields, []), indexes: json(row.indexes, []) })) });
    const tools = values(spec.externalTools);
    if (tools.length) await tx.externalTool.createMany({ data: tools.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null })) });
    const processes = values(spec.processes);
    if (processes.length) await tx.process.createMany({ data: processes.map((row) => ({ ...stamp(row), service_id: row.serviceId, name: row.name, description: row.description ?? '' })) });
    const cronJobs = values(spec.cronJobs);
    if (cronJobs.length) await tx.cronJob.createMany({ data: cronJobs.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, schedule: row.schedule, timezone: row.timezone ?? 'UTC' })) });
    const workflows = values(spec.workflows);
    if (workflows.length) await tx.workflow.createMany({ data: workflows.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? '', elements: json(row.elements, {}), connectors: json(row.connectors, {}) })) });
    const variables = values(spec.variables);
    if (variables.length) await tx.environmentVariables.createMany({ data: variables.map((row) => ({ ...stamp(row), key: row.name, value: row.value || null, kind: row.kind ?? 'plaintext', file_name: row.fileName ?? null, applies_to_future_services: true })) });
    const associations = values(spec.variableServiceAssociations);
    if (associations.length) await tx.variableServiceAssociation.createMany({ data: associations.map((row) => ({ ...stamp(row), service_id: row.serviceId, variable_id: row.variableId, override_value: row.overrideValue ?? null })) });
    const plugins = spec.plugins ?? [];
    if (plugins.length)
      await tx.pluginInstallation.createMany({
        data: plugins.map((plugin, index) => ({
          id: `${id}-${index}-${plugin.id}`.replace(/[^A-Za-z0-9-]/g, '-'),
          project_id: id,
          plugin_id: plugin.id,
          version: plugin.version,
          enabled: plugin.enabled,
          config: json(plugin.configuration, {}),
          service_ids: json(plugin.serviceIds, []),
          service_config: json(plugin.serviceConfiguration, {}),
          refinements: json(plugin.refinements, []),
          cron_job_ids: json(plugin.cronJobIds, []),
          database_ids: json(plugin.databaseIds, []),
          tool_ids: json(plugin.toolIds, []),
          // The export lists installations by creation time: one millisecond apart keeps the specification's order.
          created_at: new Date(now.getTime() + index),
          updated_at: new Date(now.getTime() + index),
        })),
      });
  });
  await writeFile(resolve(ensureStateDir(folder), 'project.json'), `${JSON.stringify({ projectId: id, backend: 'local' }, null, 2)}\n`);
  return { id, name, slug, folder };
}
