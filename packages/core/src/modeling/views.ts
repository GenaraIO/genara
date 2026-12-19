import type {
  CronJob, DataType, Database, DatabaseCollection, DatabaseTable, Derivation, Endpoint, EndpointResponseAssociation, EnumDefinition, Event, Field, Process, Service,
} from '../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import type { EnvironmentVariables, ExternalTool, RuleSet, VariableServiceAssociation } from '../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import type { CollectionResponse } from '../schemas/collection';
import type { EnumResponse } from '../schemas/enum';
import type { TableResponse } from '../schemas/table';
import type { Workflow } from '../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';
import { buildConnectorViews, buildElementViews, readGraph, type WorkflowLabels } from './workflow-graph';

// The shapes the UI reads (camelCase, ISO dates); they are also the snapshots the history keeps.
export const buildServiceView = (row: Service) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  baseUrl: row.base_url,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildResponseView = (row: EndpointResponseAssociation) => ({
  id: row.id,
  projectId: row.project_id,
  endpointId: row.endpoint_id,
  httpStatusCode: row.http_status_code,
  dataTypeId: row.data_type_id,
  isPredefinedDataType: false,
  isArray: row.is_array,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildEndpointView = (row: Endpoint & { endpoint_response_association: EndpointResponseAssociation[] }) => ({
  id: row.id,
  projectId: row.project_id,
  serviceId: row.service_id,
  name: row.name,
  method: row.method,
  path: row.path,
  description: row.description,
  queryParamDatatypeId: row.query_param_datatype_id,
  pathParamDatatypeId: row.path_param_datatype_id,
  bodyDatatypeId: row.body_datatype_id,
  headerDatatypeId: row.header_datatype_id,
  formDatatypeId: row.form_datatype_id,
  allowedRoles: row.allowed_roles,
  authenticatedAccess: row.authenticated_access,
  responseDataTypes: [...row.endpoint_response_association].sort((a, b) => a.created_at.getTime() - b.created_at.getTime()).map(buildResponseView),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildFieldView = (row: Field) => ({
  id: row.id,
  projectId: row.project_id,
  parentDataTypeId: row.parent_data_type_id,
  dataTypeId: row.data_type_id,
  isPredefinedDataType: row.is_predefined_data_type,
  dataTypePlugin: row.data_type_plugin,
  name: row.name,
  description: row.description,
  isRequired: row.is_required,
  isNullable: row.is_nullable,
  isArray: row.is_array,
  constraints: row.constraints,
  enumId: row.enum_id,
  enumValues: row.enum_values,
  ruleSetId: row.rule_set_id,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildDataTypeView = (row: DataType & { field: Field[]; derivation: Derivation[] }) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  declarationStyle: row.declaration_style,
  declarationStylePlugin: row.declaration_style_plugin,
  fields: [...row.field].sort((a, b) => a.created_at.getTime() - b.created_at.getTime()).map(buildFieldView),
  baseTypeIds: [...row.derivation].sort((a, b) => a.position - b.position).map((entry) => entry.base_data_type_id),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildProcessView = (row: Process) => ({
  id: row.id,
  projectId: row.project_id,
  serviceId: row.service_id,
  name: row.name,
  description: row.description,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildCronJobView = (row: CronJob) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  schedule: row.schedule,
  timezone: row.timezone,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildEventView = (row: Event) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  payloadDataTypeId: row.payload_data_type_id,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildEnumView = (row: EnumDefinition): EnumResponse => ({
  id: row.id,
  name: row.name,
  description: row.description,
  kind: row.kind as EnumResponse['kind'],
  members: row.members as EnumResponse['members'],
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

// The database without its counts and access; that is what the history keeps.
export const buildDatabaseSnapshot = (row: Database) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  kind: row.kind,
  engine: row.engine,
  ...(row.validation ? { validation: row.validation } : {}),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildTableView = (row: DatabaseTable): TableResponse => ({
  id: row.id,
  databaseId: row.database_id,
  name: row.name,
  description: row.description,
  columns: row.columns as TableResponse['columns'],
  foreignKeys: row.foreign_keys as TableResponse['foreignKeys'],
  indexes: row.indexes as NonNullable<TableResponse['indexes']>,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildCollectionView = (row: DatabaseCollection): CollectionResponse => ({
  id: row.id,
  databaseId: row.database_id,
  name: row.name,
  description: row.description,
  dataTypeId: row.data_type_id,
  timestamps: row.timestamps,
  fields: row.fields as CollectionResponse['fields'],
  indexes: row.indexes as CollectionResponse['indexes'],
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export type RuleSetUsageView = { fieldId: string; fieldName: string; dataTypeId: string; dataTypeName: string };

// A masked value is never stored and a secret or file has none; the view says null for them whatever a column holds.
export const buildEnvironmentVariableView = (row: EnvironmentVariables & { variable_service_association: VariableServiceAssociation[] }) => {
  const hasValue = row.kind === 'plaintext' && !row.masked;
  const links = [...row.variable_service_association].sort((a, b) => a.service_id.localeCompare(b.service_id));
  return {
    id: row.id,
    key: row.key,
    value: hasValue ? row.value : null,
    kind: (row.kind === 'secret' || row.kind === 'file' ? row.kind : 'plaintext') as 'plaintext' | 'secret' | 'file',
    ...(row.kind === 'file' && row.file_name ? { fileName: row.file_name } : {}),
    masked: row.masked,
    appliesToFutureServices: row.applies_to_future_services,
    serviceIds: links.map((link) => link.service_id),
    overrides: Object.fromEntries(links.filter((link) => hasValue && link.override_value !== null).map((link) => [link.service_id, link.override_value as string])),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
};

// The history never keeps a value or an own value of a service.
export const buildEnvironmentVariableSnapshot = (row: EnvironmentVariables & { variable_service_association: VariableServiceAssociation[] }) => {
  const { value: _value, overrides: _overrides, ...rest } = buildEnvironmentVariableView(row);
  return rest;
};

export const buildRuleSetSnapshot = (row: RuleSet) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  fieldType: row.field_type,
  description: row.description,
  constraints: row.constraints ?? {},
  suggestFor: Array.isArray(row.suggest_for) ? (row.suggest_for as string[]) : [],
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const buildRuleSetView = (row: RuleSet, usedBy: RuleSetUsageView[]) => ({ ...buildRuleSetSnapshot(row), usedBy });

export const buildExternalToolSnapshot = (row: ExternalTool) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export type ToolAccessView = { actorType: string; actorRef: string; endpointKey: string | null; workflows: { id: string; name: string }[] };

// Who may call a tool is a workflow arrow; the caller passes what the arrows grant.
export const buildExternalToolView = (row: ExternalTool, access: ToolAccessView[] = []) => ({ ...buildExternalToolSnapshot(row), access });

export function buildWorkflowView(row: Workflow, labels: WorkflowLabels) {
  const graph = readGraph(row);
  const elements = buildElementViews(graph, labels);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    elements,
    connectors: buildConnectorViews(graph, new Set(elements.map((element) => element.id))),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// Name, description and canvas as one history state; the canvas version is no part of it.
export const buildWorkflowSnapshot = (row: Workflow) => ({ id: row.id, name: row.name, description: row.description, canvas: readGraph(row) });
