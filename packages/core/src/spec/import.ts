import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { connectionIdOf, migrateSpec12To13, type ProjectSpecification } from '@genara-io/model';
import { linkFolderToLocalProject, readProjectState, writeProjectState } from '../config';
import { getDb } from '../db';
import { saveProjectFolder } from '../project-folder-db';
import { databaseKinds, documentValidations, enumKinds, toVariableKindMember } from '../modeling/enum-values';
import { forgetProjectSlug, saveProjectSlug } from '../project-slugs';
import { pickFreeSlug } from '../projects';
import { assertFolderFree } from '../project-folder';

// The way back from a specification to the tables: `genara init --from-spec`. The project is a copy with ids of its
// own: a project lives on the platform or in the local database, never in both, so a copy shares no id with where its
// specification came from. Every reference inside the copy follows its new ids. What the export derives is not stored:
// predefined data types and inherited field copies. A connection's id follows its two ends, so it is derived anew.

export class SpecImportError extends Error {
  constructor(
    readonly code: 'ERR_SPEC_INVALID',
    message: string,
  ) {
    super(message);
  }
}

type Spec = ProjectSpecification;
type Row = { id?: string; createdAt?: unknown; updatedAt?: unknown };

const json = (value: unknown, fallback: unknown): never => (value ?? fallback) as never;
const values = <T>(record: Record<string, T> | undefined): T[] => Object.values(record ?? {});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * The specification with a new id for the project and for every entry of its lists (services, data types, fields …),
 * and each place that names one of them, in a key or a value, renamed with it. Other ids (the namespace in a plugin's
 * registry id, a user) stay as they are.
 */
export function renewIds<T extends Spec>(spec: T, newId: () => string = randomUUID): T {
  const renewed = new Map<string, string>();
  const take = (id: unknown): void => {
    if (typeof id === 'string' && new RegExp(`^${UUID.source}$`, 'i').test(id) && !renewed.has(id.toLowerCase())) renewed.set(id.toLowerCase(), newId());
  };
  take(spec.id);
  for (const list of Object.values(spec)) {
    if (list === null || typeof list !== 'object' || Array.isArray(list)) continue;
    for (const row of Object.values(list)) if (row !== null && typeof row === 'object') take((row as Row).id);
  }
  let text = JSON.stringify(spec).replace(UUID, (id) => renewed.get(id.toLowerCase()) ?? id);
  // Actor and workload ids are derived from names (ac_…, wl_…), not UUIDs: they get new ones too, wherever they are named.
  for (const list of [spec.actors, spec.workloads]) {
    for (const key of Object.keys(list ?? {})) if (!renewed.has(key.toLowerCase())) text = text.split(JSON.stringify(key)).join(JSON.stringify(newId()));
  }
  return rederiveConnectionIds(JSON.parse(text) as T);
}

/** The connections keyed by the id their new ends derive, and every flow edge pointing at the new id. */
function rederiveConnectionIds<T extends Spec>(spec: T): T {
  const moved = new Map<string, string>();
  const connections = Object.fromEntries(
    Object.entries(spec.connections ?? {}).map(([old, connection]) => {
      const id = connectionIdOf(connection.from, connection.to);
      moved.set(old, id);
      return [id, { ...connection, id }];
    }),
  );
  const flows = Object.fromEntries(
    Object.entries(spec.flows ?? {}).map(([key, flow]) => [
      key,
      { ...flow, edges: Object.fromEntries(Object.entries(flow.edges).map(([edgeKey, edge]) => [edgeKey, { ...edge, connectionId: moved.get(edge.connectionId) ?? edge.connectionId }])) },
    ]),
  );
  return { ...spec, connections, flows };
}

type Plugin = NonNullable<Spec['plugins']>[number];

// Keeps letters, digits and dashes; everything else of the plugin's id, such as the slash, becomes a dash.
const buildInstallationId = (projectId: string, index: number, pluginId: string): string => `${projectId}-${index}-${pluginId}`.replace(/[^A-Za-z0-9-]/g, '-');

/** The named elements the specification really has, each once. */
const pickPresent = (ids: string[] | undefined, elements: Record<string, unknown> | undefined): string[] => [...new Set(ids ?? [])].filter((id) => Object.hasOwn(elements ?? {}, id));

const losesScope = (ids: string[] | undefined, elements: Record<string, unknown> | undefined): boolean => (ids ?? []).length > 0 && pickPresent(ids, elements).length === 0;

export type ImportOptions = {
  folder: string;
  name?: string;
  slug?: string;
  /** The project the folder holds now, which the copy replaces there: a cloned folder of a local project. */
  replacing?: string;
  now?: Date;
  /** Makes the new ids; a test passes one that counts. */
  newId?: () => string;
};

/** Creates a local project as a copy of a specification, every id new, and the folder's pointer file. */
export async function importProjectSpecification(given: Spec, options: ImportOptions): Promise<{ id: string; name: string; slug: string; folder: string }> {
  const db = getDb();
  const now = options.now ?? new Date();
  if (!given.id) throw new SpecImportError('ERR_SPEC_INVALID', 'the specification has no project id');
  // A specification from before 13.0.0 is migrated first: its workflows become connections and flows.
  const spec = renewIds(migrateSpec12To13(given).spec as Spec, options.newId);
  const id = spec.id!;
  const folder = resolve(options.folder);
  // A folder belongs to one project: a new or empty one, or the folder of the project this copy replaces.
  assertFolderFree(folder, options.replacing);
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

  await saveProjectFolder(id, folder);
  await saveProjectSlug(id, slug);
  await db.$transaction(async (tx) => {
    await tx.project.create({ data: { id, name, description: spec.description || null, created_at: now, updated_at: now } });
    if (dataTypes.length) await tx.dataType.createMany({ data: dataTypes.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, declaration_style: row.declarationStyle ?? null, declaration_style_plugin: row.declarationStylePlugin ?? null })) });
    const derivations = values(spec.derivations);
    if (derivations.length) await tx.derivation.createMany({ data: derivations.map((row) => ({ ...stamp(row), data_type_id: row.dataTypeId, base_data_type_id: row.baseDataTypeId, position: row.position ?? 0 })) });
    const ruleSets = values(spec.ruleSets);
    if (ruleSets.length) await tx.ruleSet.createMany({ data: ruleSets.map((row) => ({ ...stamp(row), name: row.name, field_type: row.fieldType, description: row.description ?? null, constraints: json(row.constraints, {}) })) });
    const suggestions = ruleSets.flatMap((row) => [...new Set(row.suggestFor ?? [])].map((name) => ({ rule_set_id: row.id!, field_name: name })));
    if (suggestions.length) await tx.ruleSetSuggestion.createMany({ data: suggestions });
    const enums = values(spec.enums);
    if (enums.length) await tx.enumDefinition.createMany({ data: enums.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null, kind: enumKinds.toMember(row.kind), members: json(row.members, []) })) });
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
        })),
      });
    const responses = values(spec.endpointResponseDataTypeAssociations);
    if (responses.length) await tx.endpointResponseAssociation.createMany({ data: responses.map((row) => ({ ...stamp(row), http_status_code: row.httpStatusCode, endpoint_id: row.endpointId, data_type_id: row.dataTypeId ?? null, is_predefined_data_type: row.dataTypeId !== undefined && !own.has(row.dataTypeId), is_array: row.isArray === true })) });
    const events = values(spec.events);
    if (events.length) await tx.event.createMany({ data: events.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, payload_data_type_id: row.payloadDataTypeId })) });
    const databases = values(spec.databases);
    if (databases.length) await tx.database.createMany({ data: databases.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null, engine: row.engine ?? 'postgresql', kind: databaseKinds.toMember(row.kind ?? 'relational'), validation: row.validation ? documentValidations.toMember(row.validation) : null })) });
    const tables = values(spec.tables);
    if (tables.length) await tx.databaseTable.createMany({ data: tables.map((row) => ({ ...stamp(row), database_id: row.databaseId, name: row.name, description: row.description ?? null, columns: json(row.columns, []), foreign_keys: json(row.foreignKeys, []), indexes: json(row.indexes, []) })) });
    const collections = values(spec.collections);
    if (collections.length) await tx.databaseCollection.createMany({ data: collections.map((row) => ({ ...stamp(row), database_id: row.databaseId, name: row.name, description: row.description ?? null, data_type_id: row.dataTypeId ?? null, timestamps: row.timestamps ?? true, fields: json(row.fields, []), indexes: json(row.indexes, []) })) });
    const tools = values(spec.externalTools);
    if (tools.length) await tx.externalTool.createMany({ data: tools.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? null })) });
    const functions = values(spec.functions);
    if (functions.length)
      await tx.serviceFunction.createMany({
        data: functions.map((row) => ({ ...stamp(row), service_id: row.serviceId, name: row.name, description: row.description ?? '', input_data_type_id: row.inputDataTypeId ?? null, output_data_type_id: row.outputDataTypeId ?? null })),
      });
    const cronJobs = values(spec.cronJobs);
    if (cronJobs.length) await tx.cronJob.createMany({ data: cronJobs.map((row) => ({ ...stamp(row), name: row.name, description: row.description || null, schedule: row.schedule, timezone: row.timezone ?? 'UTC' })) });
    const flows = values(spec.flows);
    if (flows.length) await tx.flow.createMany({ data: flows.map((row) => ({ ...stamp(row), name: row.name, description: row.description ?? '', nodes: json(row.nodes, {}), edges: json(row.edges, {}) })) });
    const connections = Object.entries(spec.connections ?? {});
    if (connections.length)
      await tx.connection.createMany({
        data: connections.map(([connectionId, row]) => ({
          ...stamp({ ...row, id: connectionId }),
          from_type: row.from.type, from_id: row.from.id, from_endpoint_key: row.from.endpointKey ?? null,
          to_type: row.to.type, to_id: row.to.id, to_endpoint_key: row.to.endpointKey ?? null,
          access: row.access === 'read' ? 'read' : null,
        })),
      });
    const actors = Object.entries(spec.actors ?? {});
    if (actors.length)
      await tx.actor.createMany({
        data: actors.map(([actorId, row]) => ({
          ...stamp({ ...row, id: actorId }),
          name: row.name, description: row.description ?? null, identity: row.identity.kind, role: row.identity.kind === 'role' ? row.identity.role : null,
        })),
      });
    const workloads = Object.entries(spec.workloads ?? {});
    if (workloads.length) await tx.workload.createMany({ data: workloads.map(([workloadId, row]) => ({ ...stamp({ ...row, id: workloadId }), name: row.name, description: row.description ?? null })) });
    const workloadServices = workloads.flatMap(([workloadId, row]) => pickPresent(row.serviceIds, spec.services).map((serviceId) => ({ workload_id: workloadId, service_id: serviceId })));
    if (workloadServices.length) await tx.workloadService.createMany({ data: workloadServices });
    const variables = values(spec.variables);
    if (variables.length) await tx.environmentVariables.createMany({ data: variables.map((row) => ({ ...stamp(row), key: row.name, value: row.value || null, kind: toVariableKindMember(row.kind ?? 'plaintext'), file_name: row.fileName ?? null, applies_to_future_services: true })) });
    const associations = values(spec.variableServiceAssociations);
    if (associations.length) await tx.variableServiceAssociation.createMany({ data: associations.map((row) => ({ ...stamp(row), service_id: row.serviceId, variable_id: row.variableId, override_value: row.overrideValue ?? null })) });
    // No service and no database means all of them: a plugin whose chosen ones are all gone stays out, as one that is switched off does.
    const plugins = (spec.plugins ?? []).filter((plugin) => plugin.enabled && !losesScope(plugin.serviceIds, spec.services) && !losesScope(plugin.databaseIds, spec.databases));
    if (plugins.length)
      await tx.pluginInstallation.createMany({
        data: plugins.map((plugin, index) => ({
          id: buildInstallationId(id, index, plugin.id),
          project_id: id,
          plugin_id: plugin.id,
          version: plugin.version,
          config: json(plugin.configuration, {}),
          service_config: json(plugin.serviceConfiguration, {}),
          refinements: json(plugin.refinements, []),
          // The export lists installations by creation time: one millisecond apart keeps the specification's order.
          created_at: new Date(now.getTime() + index),
          updated_at: new Date(now.getTime() + index),
        })),
      });
    const scoped = <Row>(pick: (plugin: Plugin) => string[], build: (pluginId: string, elementId: string) => Row): Row[] =>
      plugins.flatMap((plugin, index) => pick(plugin).map((elementId) => build(buildInstallationId(id, index, plugin.id), elementId)));
    const pluginServices = scoped((plugin) => pickPresent(plugin.serviceIds, spec.services), (plugin_installation_id, service_id) => ({ plugin_installation_id, service_id }));
    if (pluginServices.length) await tx.pluginInstallationService.createMany({ data: pluginServices });
    const pluginCronJobs = scoped((plugin) => pickPresent(plugin.cronJobIds, spec.cronJobs), (plugin_installation_id, cron_job_id) => ({ plugin_installation_id, cron_job_id }));
    if (pluginCronJobs.length) await tx.pluginInstallationCronJob.createMany({ data: pluginCronJobs });
    const pluginDatabases = scoped((plugin) => pickPresent(plugin.databaseIds, spec.databases), (plugin_installation_id, database_id) => ({ plugin_installation_id, database_id }));
    if (pluginDatabases.length) await tx.pluginInstallationDatabase.createMany({ data: pluginDatabases });
    const pluginTools = scoped((plugin) => pickPresent(plugin.toolIds, spec.externalTools), (plugin_installation_id, external_tool_id) => ({ plugin_installation_id, external_tool_id }));
    if (pluginTools.length) await tx.pluginInstallationTool.createMany({ data: pluginTools });
  }).catch(async (error: unknown) => {
    // The name stays free for the next try.
    await forgetProjectSlug(id);
    throw error;
  });
  if (options.replacing) writeProjectState(folder, { ...readProjectState(folder), projectId: id, backend: 'local' });
  else linkFolderToLocalProject(folder, id);
  return { id, name, slug, folder };
}
