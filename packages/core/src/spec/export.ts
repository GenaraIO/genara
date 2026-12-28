import type { ProjectSpecification } from '@genara-io/model';
import { findSpecIssues, formatSpecIssues } from './check';
import { getDb } from '../db';
import { databaseKinds, documentValidations, enumKinds, readVariableKind } from '../modeling/enum-values';
import { includeElements, readElements } from '../modeling/plugin-elements';
import { includeServices, includeSuggestions } from '../modeling/views';
import { readProjectSlug } from '../project-slugs';
import { buildProjectSpecification, type RawProjectGraph } from './build';

export class SpecExportError extends Error {
  constructor(
    readonly code: 'ERR_PROJECT_NOT_FOUND' | 'ERR_SPEC_INVALID',
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

/** Reads every table of the project into the raw graph the builder takes. */
export async function readProjectGraph(projectId: string): Promise<RawProjectGraph> {
  const db = getDb();
  const project = await db.project.findFirst({ where: { id: projectId, deleted_at: null } });
  if (!project) throw new SpecExportError('ERR_PROJECT_NOT_FOUND', 'Project not found.');
  const where = { project_id: projectId };
  const order = { orderBy: { created_at: 'asc' as const } };
  const [variables, associations, dataTypes, derivations, fields, ruleSets, services, endpoints, events, tables, enums, functions, cronJobs, flows, connections, actors, workloads, collections, databases, tools, responses, installations, slug] = await Promise.all([
    db.environmentVariables.findMany({ where, ...order }),
    db.variableServiceAssociation.findMany({ where, ...order }),
    db.dataType.findMany({ where, ...order }),
    db.derivation.findMany({ where, orderBy: { position: 'asc' } }),
    db.field.findMany({ where, ...order }),
    db.ruleSet.findMany({ where, include: includeSuggestions, ...order }),
    db.service.findMany({ where, ...order }),
    db.endpoint.findMany({ where, ...order }),
    db.event.findMany({ where, ...order }),
    db.databaseTable.findMany({ where, ...order }),
    db.enumDefinition.findMany({ where, ...order }),
    db.serviceFunction.findMany({ where, ...order }),
    db.cronJob.findMany({ where, ...order }),
    db.flow.findMany({ where, ...order }),
    db.connection.findMany({ where, ...order }),
    db.actor.findMany({ where, ...order }),
    db.workload.findMany({ where, include: includeServices, ...order }),
    db.databaseCollection.findMany({ where, ...order }),
    db.database.findMany({ where, ...order }),
    db.externalTool.findMany({ where, ...order }),
    db.endpointResponseAssociation.findMany({ where, ...order }),
    db.pluginInstallation.findMany({ where, include: includeElements, ...order }),
    readProjectSlug(projectId),
  ]);
  const base = (row: { id: string; project_id: string; created_at: Date; updated_at: Date }) => ({ id: row.id, projectId: row.project_id, createdAt: row.created_at, updatedAt: row.updated_at });

  return {
    id: project.id,
    name: project.name,
    slug,
    description: project.description,
    createdAt: project.created_at,
    updatedAt: project.updated_at,
    variables: variables.map((row) => ({ ...base(row), key: row.key, value: row.value, kind: readVariableKind(row.kind), fileName: row.file_name, masked: row.masked, appliesToFutureServices: row.applies_to_future_services })),
    variableServiceAssociations: associations.map((row) => ({ ...base(row), serviceId: row.service_id, variableId: row.variable_id, overrideValue: row.override_value })),
    dataTypes: dataTypes.map((row) => ({ ...base(row), name: row.name, description: row.description, declarationStyle: row.declaration_style, declarationStylePlugin: row.declaration_style_plugin })),
    derivations: derivations.map((row) => ({ ...base(row), dataTypeId: row.data_type_id, baseDataTypeId: row.base_data_type_id, position: row.position })),
    fields: fields.map((row) => ({
      ...base(row),
      name: row.name,
      parentDataTypeId: row.parent_data_type_id,
      dataTypeId: row.data_type_id,
      description: row.description,
      isRequired: row.is_required,
      isNullable: row.is_nullable,
      isArray: row.is_array,
      isPredefinedDataType: row.is_predefined_data_type,
      dataTypePlugin: row.data_type_plugin,
      constraints: row.constraints,
      enumId: row.enum_id,
      enumValues: row.enum_values,
      ruleSetId: row.rule_set_id,
    })),
    ruleSets: ruleSets.map((row) => ({ ...base(row), name: row.name, fieldType: row.field_type, description: row.description, constraints: row.constraints, suggestFor: row.rule_set_suggestion.map((entry) => entry.field_name) })),
    services: services.map((row) => ({ ...base(row), name: row.name, description: row.description, baseUrl: row.base_url })),
    endpoints: endpoints.map((row) => ({
      ...base(row),
      name: row.name,
      description: row.description,
      method: row.method,
      path: row.path,
      serviceId: row.service_id,
      queryParamDatatypeId: row.query_param_datatype_id,
      pathParamDatatypeId: row.path_param_datatype_id,
      bodyDatatypeId: row.body_datatype_id,
      headerDatatypeId: row.header_datatype_id,
      formDatatypeId: row.form_datatype_id,
    })),
    events: events.map((row) => ({ ...base(row), name: row.name, description: row.description, payloadDataTypeId: row.payload_data_type_id })),
    tables: tables.map((row) => ({ ...base(row), databaseId: row.database_id, name: row.name, description: row.description, columns: row.columns, foreignKeys: row.foreign_keys, indexes: row.indexes })),
    enums: enums.map((row) => ({ ...base(row), name: row.name, description: row.description, kind: enumKinds.toValue(row.kind), members: row.members })),
    functions: functions.map((row) => ({ ...base(row), name: row.name, description: row.description, serviceId: row.service_id, inputDataTypeId: row.input_data_type_id, outputDataTypeId: row.output_data_type_id })),
    cronJobs: cronJobs.map((row) => ({ ...base(row), name: row.name, description: row.description, schedule: row.schedule, timezone: row.timezone })),
    flows: flows.map((row) => ({ ...base(row), name: row.name, description: row.description, nodes: row.nodes, edges: row.edges })),
    connections: connections.map((row) => ({
      ...base(row),
      from: { type: row.from_type, id: row.from_id, endpointKey: row.from_endpoint_key },
      to: { type: row.to_type, id: row.to_id, endpointKey: row.to_endpoint_key },
      access: row.access,
    })),
    actors: actors.map((row) => ({ ...base(row), name: row.name, description: row.description, identityKind: row.identity, role: row.role })),
    workloads: workloads.map((row) => ({ ...base(row), name: row.name, description: row.description, serviceIds: row.workload_service.map((entry) => entry.service_id) })),
    collections: collections.map((row) => ({ ...base(row), databaseId: row.database_id, name: row.name, description: row.description, dataTypeId: row.data_type_id, timestamps: row.timestamps, fields: row.fields, indexes: row.indexes })),
    databases: databases.map((row) => ({ ...base(row), name: row.name, description: row.description, engine: row.engine, kind: databaseKinds.toValue(row.kind), validation: row.validation && documentValidations.toValue(row.validation) })),
    externalTools: tools.map((row) => ({ ...base(row), name: row.name, description: row.description })),
    endpointResponseAssociations: responses.map((row) => ({
      ...base(row),
      httpStatusCode: row.http_status_code,
      endpointId: row.endpoint_id,
      dataTypeId: row.data_type_id,
      isPredefinedDataType: row.is_predefined_data_type,
      isArray: row.is_array,
    })),
    pluginInstallations: installations.map((row) => ({
      ...base(row),
      pluginId: row.plugin_id,
      version: row.version,
      config: row.config,
      appliesTo: readElements(row),
    })),
  };
}

/** The specification of a project, read from the tables and checked against the spec library's schema. */
export async function buildProjectSpecificationFromDb(projectId: string): Promise<ProjectSpecification> {
  const spec = buildProjectSpecification(await readProjectGraph(projectId));
  const issues = findSpecIssues(spec);
  if (issues.length > 0) throw new SpecExportError('ERR_SPEC_INVALID', `The model is not a valid specification: ${formatSpecIssues(issues, 5).join('; ')}`, issues);
  return spec;
}

export { buildProjectSpecificationFromDb as buildProjectSpecification };
