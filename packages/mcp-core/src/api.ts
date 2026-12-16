import type { FieldConstraints } from '@genara-io/sdk-spec';
import type { Backend } from './backend';
import { GenaraApiError } from './errors';
import type { WorkflowGraph } from './workflow-doc';

// Paths are relative to project-service. The Backend owns the base URL and the credential
// (see backend.ts for why that split exists).
const projectPath = (projectId: string) => `/${projectId}`;
const servicesPath = (projectId: string) => `${projectPath(projectId)}/services`;
const dataTypesPath = (projectId: string) => `${projectPath(projectId)}/data-types`;
const tablesPath = (projectId: string) => `${projectPath(projectId)}/tables`;
const variablesPath = (projectId: string) => `${projectPath(projectId)}/variables`;
const endpointsPath = (projectId: string, serviceId: string) =>
  `${servicesPath(projectId)}/${serviceId}/endpoints`;
const workflowsPath = (projectId: string) => `${projectPath(projectId)}/workflows`;

const get = <T>(backend: Backend, path: string) => backend.request<T>('GET', path);

export type Project = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  architecture?: string;
};

export type Service = {
  id: string;
  name: string;
  description?: string | null;
  baseUrl?: string | null;
};

export type DataType = {
  id: string;
  name: string;
  description?: string | null;
  baseTypeIds?: string[];
  // dataTypeId is either another DataType's id, or (isPredefinedDataType) an uppercased
  // predefined type name like "STRING" — never a plain type string (project-service
  // data-types.service.ts resolveFieldType).
  fields?: {
    name: string;
    description?: string | null;
    dataTypeId: string;
    isPredefinedDataType: boolean;
    isRequired: boolean;
    isNullable?: boolean;
    isArray: boolean;
    constraints?: FieldConstraints | null;
    enumId?: string | null;
    enumValues?: (string | number)[] | null;
    ruleSetId?: string | null;
  }[];
};

export type Endpoint = {
  id: string;
  name: string;
  method: string;
  path: string;
  description?: string | null;
};

export type EnvironmentVariable = {
  id: string;
  key: string;
  value?: string | null;
  kind?: 'plaintext' | 'secret' | 'file';
  fileName?: string | null;
  masked?: boolean;
  appliesToFutureServices?: boolean;
  serviceIds?: string[];
  overrides?: Record<string, string>;
};

export type PredefinedDataType = { name: string; label: string; programmingLanguage: string };

/** Shared shape of every `:id/can-delete` route (project-service utils/reference-check.ts). */
export type CanDelete = {
  canDelete: boolean;
  planHash?: string;
  references: { type: string; label: string; items: { id: string; label: string }[] }[];
};

export type DataTypeFieldInput = {
  name: string;
  type: string;
  isRequired: boolean;
  // Absent keeps the stored one.
  isNullable?: boolean;
  isArray: boolean;
  description?: string;
  constraints?: FieldConstraints | null;
  enumId?: string | null;
  enumValues?: (string | number)[] | null;
  // The rule set the field follows; absent keeps the stored one, null clears it.
  ruleSetId?: string | null;
};

export type CreateDataTypeInput = {
  name: string;
  description?: string;
  // Ids of other data types, highest priority first; an empty list removes every base.
  baseTypeIds?: string[];
  fields?: DataTypeFieldInput[];
};

export type CreateServiceInput = {
  name: string;
  description?: string;
  baseUrl?: string;
};

export type UpdateServiceInput = { name?: string; description?: string; baseUrl?: string };

export type EndpointInput = {
  name?: string;
  method?: string;
  path?: string;
  description?: string;
  queryParamDatatypeId?: string;
  pathParamDatatypeId?: string;
  bodyDatatypeId?: string;
  headerDatatypeId?: string;
  formDatatypeId?: string;
  responseDataTypes?: { dataTypeId?: string; isPredefinedDataType?: boolean; httpStatusCode: number; isArray?: boolean }[];
};

export type CreateVariableInput = {
  key: string;
  value?: string | null;
  kind?: 'plaintext' | 'secret' | 'file';
  fileName?: string;
  masked?: boolean;
  appliesToFutureServices?: boolean;
  serviceIds?: string[];
  overrides?: Record<string, string>;
};

/** No `null` here: the update route takes a string value or leaves the field alone. */
export type UpdateVariableInput = Omit<Partial<CreateVariableInput>, 'value'> & {
  value?: string;
};

export const listProjects = (backend: Backend) =>
  get<{ data: Project[]; total: number }>(backend, '/?page=1&limit=100');

// From the list, which also resolves a slug: the list returns every Project column, so
// filtering loses nothing.
export const getProject = async (backend: Backend, projectId: string): Promise<Project> => {
  const { data } = await listProjects(backend);
  const found = data.find((project) => project.id === projectId || project.slug === projectId);
  if (!found) {
    throw new GenaraApiError(404, `no project "${projectId}" — call list_projects for the ids`);
  }
  return found;
};

/** Name and description only: the slug is the address tree's and has no route here. */
export const updateProject = (backend: Backend, projectId: string, input: { name?: string; description?: string }) =>
  backend.request<Project>('PATCH', `/${projectId}`, input);

export const PROJECT_ARCHITECTURES = [
  'microservice',
  'monolith',
  'serverless',
  'event-driven',
] as const;


export type CreateProjectInput = {
  name: string;
  slug: string;
  description?: string;
  architecture?: (typeof PROJECT_ARCHITECTURES)[number];
  template?: string;
};

export const createProject = (backend: Backend, input: CreateProjectInput) =>
  backend.request<Project>('POST', '/', input);

// Soft delete: project-service only sets deletedAt, the project stays restorable for its grace period.
export const deleteProject = (backend: Backend, projectId: string) =>
  backend.request<{ success: boolean; message?: string }>('DELETE', projectPath(projectId));

/** One row of `GET /:projectId/search` (project-service search.service.ts). */
export type SearchHit = {
  type: 'service' | 'endpoint' | 'data-type' | 'variable' | 'workflow' | 'event' | 'process';
  id: string;
  title: string;
  subtitle?: string;
  serviceId?: string;
};

export const searchProject = (backend: Backend, projectId: string, query: string) =>
  get<SearchHit[]>(backend, `${projectPath(projectId)}/search?q=${encodeURIComponent(query)}`);

export const listPredefinedDataTypes = (backend: Backend) =>
  get<PredefinedDataType[]>(backend, '/predefined-data-types');

export const listServices = (backend: Backend, projectId: string) =>
  get<Service[]>(backend, servicesPath(projectId));

export const createService = (
  backend: Backend,
  projectId: string,
  input: CreateServiceInput,
) => backend.request<Service>('POST', servicesPath(projectId), input);

export const updateService = (
  backend: Backend,
  projectId: string,
  serviceId: string,
  input: UpdateServiceInput,
) => backend.request<Service>('PATCH', `${servicesPath(projectId)}/${serviceId}`, input);

export const canDeleteService = (backend: Backend, projectId: string, serviceId: string) =>
  get<CanDelete>(backend, `${servicesPath(projectId)}/${serviceId}/can-delete`);

export const deleteService = async (backend: Backend, projectId: string, serviceId: string, cascade = false) => {
  const path = `${servicesPath(projectId)}/${serviceId}`;
  if (!cascade) return backend.request<{ success: boolean }>('DELETE', path);
  // A cascade carries the plan hash of the check it acts on, so the backend deletes only what that check listed.
  const { planHash } = await canDeleteService(backend, projectId, serviceId);
  if (!planHash) throw new Error('The can-delete check returned no plan hash, so the cascade was not sent');
  return backend.request<{ success: boolean }>('DELETE', `${path}?cascade=true&plan=${planHash}`);
};

export const listDataTypes = (backend: Backend, projectId: string) =>
  get<DataType[]>(backend, dataTypesPath(projectId));

/** Per data type id, the names of what uses it: services via endpoints, other types, events, derived types. */
export const listDataTypeReferences = (backend: Backend, projectId: string) =>
  get<Record<string, string[]>>(backend, `${dataTypesPath(projectId)}/references`);

export const createDataType = (
  backend: Backend,
  projectId: string,
  input: CreateDataTypeInput,
) => backend.request<DataType>('POST', dataTypesPath(projectId), input);

export const updateDataType = (
  backend: Backend,
  projectId: string,
  dataTypeId: string,
  input: Partial<CreateDataTypeInput>,
) => backend.request<DataType>('PATCH', `${dataTypesPath(projectId)}/${dataTypeId}`, input);

export const canDeleteDataType = (backend: Backend, projectId: string, dataTypeId: string) =>
  get<CanDelete>(backend, `${dataTypesPath(projectId)}/${dataTypeId}/can-delete`);

export const deleteDataType = (backend: Backend, projectId: string, dataTypeId: string) =>
  backend.request<{ success: boolean }>('DELETE', `${dataTypesPath(projectId)}/${dataTypeId}`);

export type TableColumn = {
  id: string;
  name: string;
  type: string;
  nullable?: boolean;
  listType?: string;
  primaryKey?: boolean;
  default?: string;
  description?: string | null;
  enumId?: string;
  enumValues?: (string | number)[];
};
export type TableForeignKey = { columnIds: string[]; targetTableId: string; targetColumnIds: string[]; onDelete?: string };
export type TableIndex = { name?: string; unique: boolean; columns: { columnId: string; direction?: 'asc' | 'desc' }[] };
export type Table = {
  id: string;
  databaseId: string;
  name: string;
  description?: string | null;
  columns: TableColumn[];
  foreignKeys: TableForeignKey[];
  indexes?: TableIndex[];
};
export type TableInput = Omit<Table, 'id' | 'databaseId'>;

export const listTables = (backend: Backend, projectId: string) => get<Table[]>(backend, tablesPath(projectId));

export type TableDesignFix =
  | { kind: 'set-type'; column: string; type: string }
  | { kind: 'drop-column'; column: string; columnId?: string }
  | { kind: 'set-reference'; column: string; targetTableId: string; targetTableName: string; targetColumn: string; targetColumnIds?: string[] }
  | { kind: 'create-reference-table'; column: string; table: string; keyType: string }
  | { kind: 'extract-list'; column: string; table: string }
  | { kind: 'set-enum'; column: string; enumId: string; enumName: string };
export type TableDesignHint = {
  kind: string;
  tableId: string;
  tableName: string;
  column: string;
  params: Record<string, string>;
  fixes: TableDesignFix[];
};

export const listTableDesignHints = (backend: Backend, projectId: string) => get<TableDesignHint[]>(backend, `${tablesPath(projectId)}/design-hints`);

export const createTable = (backend: Backend, projectId: string, input: TableInput & { databaseId: string }) =>
  backend.request<Table>('POST', tablesPath(projectId), input);

export const replaceTable = (backend: Backend, projectId: string, tableId: string, input: Partial<TableInput>) =>
  backend.request<Table>('PUT', `${tablesPath(projectId)}/${tableId}`, input);

export const deleteTable = (backend: Backend, projectId: string, tableId: string) =>
  backend.request<Table>('DELETE', `${tablesPath(projectId)}/${tableId}`);

export type ResourceKind = 'databases';
export type DatabaseKind = 'relational' | 'collection' | 'keyvalue' | 'vector';
export type AccessLevel = 'read' | 'readwrite';
export type Resource = {
  id: string;
  name: string;
  description?: string | null;
  kind?: DatabaseKind;
  tables?: number;
  access: { serviceId: string; level: AccessLevel; workflows: { id: string; name: string }[] }[];
};
const resourcesPath = (projectId: string, kind: ResourceKind) => `${projectPath(projectId)}/${kind}`;

export const listResources = (backend: Backend, projectId: string, kind: ResourceKind) =>
  get<Resource[]>(backend, resourcesPath(projectId, kind));

export const createResource = (backend: Backend, projectId: string, kind: ResourceKind, input: { name: string; description?: string; kind?: DatabaseKind }) =>
  backend.request<Resource>('POST', resourcesPath(projectId, kind), input);

export const deleteResource = (backend: Backend, projectId: string, kind: ResourceKind, id: string) =>
  backend.request<Resource>('DELETE', `${resourcesPath(projectId, kind)}/${id}`);

export type EnumMember = { name: string; value: string | number; description?: string };
export type Enum = { id: string; name: string; description?: string | null; kind: 'string' | 'number'; members: EnumMember[] };
export type EnumInput = { name: string; description?: string | null; kind: 'string' | 'number'; members: EnumMember[] };
const enumsPath = (projectId: string) => `${projectPath(projectId)}/enums`;

export const listEnums = (backend: Backend, projectId: string) => get<Enum[]>(backend, enumsPath(projectId));

export const createEnum = (backend: Backend, projectId: string, input: EnumInput) =>
  backend.request<Enum>('POST', enumsPath(projectId), input);

export const updateEnum = (backend: Backend, projectId: string, enumId: string, input: Partial<EnumInput>) =>
  backend.request<Enum>('PATCH', `${enumsPath(projectId)}/${enumId}`, input);

export const canDeleteEnum = (backend: Backend, projectId: string, enumId: string) =>
  get<CanDelete>(backend, `${enumsPath(projectId)}/${enumId}/can-delete`);

export const deleteEnum = (backend: Backend, projectId: string, enumId: string) =>
  backend.request<Enum>('DELETE', `${enumsPath(projectId)}/${enumId}`);

export type ExternalTool = { id: string; name: string; description?: string | null };
const toolsPath = (projectId: string) => `${projectPath(projectId)}/external-tools`;

export const listExternalTools = (backend: Backend, projectId: string) => get<ExternalTool[]>(backend, toolsPath(projectId));

export const createExternalTool = (backend: Backend, projectId: string, input: { name: string; description?: string }) =>
  backend.request<ExternalTool>('POST', toolsPath(projectId), input);

export const updateExternalTool = (backend: Backend, projectId: string, id: string, input: { name?: string; description?: string | null }) =>
  backend.request<ExternalTool>('PATCH', `${toolsPath(projectId)}/${id}`, input);

export const deleteExternalTool = (backend: Backend, projectId: string, id: string) =>
  backend.request<ExternalTool>('DELETE', `${toolsPath(projectId)}/${id}`);

export type RuleSet = {
  id: string;
  name: string;
  fieldType: string;
  description: string | null;
  constraints: FieldConstraints;
  suggestFor: string[];
  usedBy: { fieldId: string; fieldName: string; dataTypeId: string; dataTypeName: string }[];
};

export type RuleSetInput = {
  name?: string;
  fieldType?: string;
  description?: string | null;
  constraints?: FieldConstraints;
  suggestFor?: string[];
};

const ruleSetsPath = (projectId: string) => `${projectPath(projectId)}/rule-sets`;

export const listRuleSets = (backend: Backend, projectId: string) => get<RuleSet[]>(backend, ruleSetsPath(projectId));

export const createRuleSet = (backend: Backend, projectId: string, input: RuleSetInput) =>
  backend.request<RuleSet>('POST', ruleSetsPath(projectId), input);

export const updateRuleSet = (backend: Backend, projectId: string, id: string, input: RuleSetInput) =>
  backend.request<RuleSet>('PATCH', `${ruleSetsPath(projectId)}/${id}`, input);

// The route answers 204 without a body, which the backend's JSON read rejects; that is the success.
export const deleteRuleSet = (backend: Backend, projectId: string, id: string): Promise<void> =>
  backend.request<void>('DELETE', `${ruleSetsPath(projectId)}/${id}`).catch((error: unknown) => {
    if (error instanceof SyntaxError) return;
    throw error;
  });

export const listEndpoints = (backend: Backend, projectId: string, serviceId: string) =>
  get<Endpoint[]>(backend, endpointsPath(projectId, serviceId));

export const createEndpoint = (
  backend: Backend,
  projectId: string,
  serviceId: string,
  input: EndpointInput,
) => backend.request<Endpoint>('POST', endpointsPath(projectId, serviceId), input);

export const updateEndpoint = (
  backend: Backend,
  projectId: string,
  serviceId: string,
  endpointId: string,
  input: EndpointInput,
) =>
  backend.request<Endpoint>(
    'PATCH',
    `${endpointsPath(projectId, serviceId)}/${endpointId}`,
    input,
  );

export const canDeleteEndpoint = (
  backend: Backend,
  projectId: string,
  serviceId: string,
  endpointId: string,
) => get<CanDelete>(backend, `${endpointsPath(projectId, serviceId)}/${endpointId}/can-delete`);

export const deleteEndpoint = (
  backend: Backend,
  projectId: string,
  serviceId: string,
  endpointId: string,
) =>
  backend.request<{ success: boolean }>(
    'DELETE',
    `${endpointsPath(projectId, serviceId)}/${endpointId}`,
  );

export const listEnvironmentVariables = (backend: Backend, projectId: string) =>
  get<EnvironmentVariable[]>(backend, variablesPath(projectId));

export const createEnvironmentVariable = (
  backend: Backend,
  projectId: string,
  input: CreateVariableInput,
) => backend.request<EnvironmentVariable>('POST', variablesPath(projectId), input);

export const updateEnvironmentVariable = (
  backend: Backend,
  projectId: string,
  variableId: string,
  input: UpdateVariableInput,
) =>
  backend.request<EnvironmentVariable>(
    'PATCH',
    `${variablesPath(projectId)}/${variableId}`,
    input,
  );

/** project-service workflows.service.ts WorkflowView, without the timestamps nobody reads. */
export type Workflow = {
  id: string;
  name: string;
  description: string;
  elements: {
    id: string;
    type: 'endpoint' | 'event' | 'process' | 'actor' | 'database' | 'cronJob' | 'service' | 'externalTool';
    label: string;
    refId?: string;
    eventType?: string;
    schedule?: string;
    timezone?: string;
    missing?: boolean;
  }[];
  connectors: { id: string; originId: string; destinationId: string; access?: AccessLevel }[];
};

export type WorkflowPaletteEntry = { id: string; label: string; detail?: string; serviceId?: string };

export type WorkflowPalette = {
  endpoints: WorkflowPaletteEntry[];
  events: WorkflowPaletteEntry[];
  processes: WorkflowPaletteEntry[];
  databases: WorkflowPaletteEntry[];
  // Absent from a project-service older than the service element.
  services?: WorkflowPaletteEntry[];
  // Absent from a project-service older than external tools.
  tools?: WorkflowPaletteEntry[];
  cronJobs?: WorkflowPaletteEntry[];
};

export type WorkflowInput = { name?: string; description?: string };

export const listWorkflows = (backend: Backend, projectId: string) =>
  get<Workflow[]>(backend, workflowsPath(projectId));

export const getWorkflow = (backend: Backend, projectId: string, workflowId: string) =>
  get<Workflow>(backend, `${workflowsPath(projectId)}/${workflowId}`);

export const getWorkflowPalette = (backend: Backend, projectId: string) =>
  get<WorkflowPalette>(backend, `${workflowsPath(projectId)}/palette`);

export type ServiceDependency = {
  fromServiceId: string;
  toServiceId: string;
  workflows: { id: string; name: string }[];
};

export const listServiceDependencies = (backend: Backend, projectId: string) =>
  get<ServiceDependency[]>(backend, `${workflowsPath(projectId)}/service-dependencies`);

export const createWorkflow = (
  backend: Backend,
  projectId: string,
  input: WorkflowInput & { name: string },
) => backend.request<Workflow>('POST', workflowsPath(projectId), input);

export const updateWorkflow = (
  backend: Backend,
  projectId: string,
  workflowId: string,
  input: WorkflowInput,
) => backend.request<Workflow>('PATCH', `${workflowsPath(projectId)}/${workflowId}`, input);

export const deleteWorkflow = (backend: Backend, projectId: string, workflowId: string) =>
  backend.request<{ success: boolean }>('DELETE', `${workflowsPath(projectId)}/${workflowId}`);

/** The canvas as JSON with the version a write against it must name. */
export const loadWorkflowCanvas = (backend: Backend, projectId: string, workflowId: string) =>
  get<WorkflowGraph & { version: number }>(backend, `${workflowsPath(projectId)}/${workflowId}/canvas`);

// With the version it was read at, so a canvas written in between refuses the edit (409) instead of losing it.
export const storeWorkflowCanvas = (
  backend: Backend,
  projectId: string,
  workflowId: string,
  graph: WorkflowGraph,
  version: number,
) =>
  backend.request<{ success: true; version: number }>('PUT', `${workflowsPath(projectId)}/${workflowId}/canvas`, {
    elements: graph.elements,
    connectors: graph.connectors,
    version,
  });

export type ProjectEvent = {
  id: string;
  name: string;
  description: string | null;
  payloadDataTypeId: string;
};

export const listEvents = (backend: Backend, projectId: string) =>
  get<ProjectEvent[]>(backend, `${projectPath(projectId)}/events`);

type EventInput = { name: string; description?: string; payloadDataTypeId: string };

export const createEvent = (backend: Backend, projectId: string, input: EventInput) =>
  backend.request<ProjectEvent>('POST', `${projectPath(projectId)}/events`, input);

export const updateEvent = (backend: Backend, projectId: string, eventId: string, input: Partial<EventInput>) =>
  backend.request<ProjectEvent>('PATCH', `${projectPath(projectId)}/events/${eventId}`, input);

export const canDeleteEvent = (backend: Backend, projectId: string, eventId: string) =>
  get<CanDelete>(backend, `${projectPath(projectId)}/events/${eventId}/can-delete`);

export const deleteEvent = (backend: Backend, projectId: string, eventId: string) =>
  backend.request<{ success: boolean }>('DELETE', `${projectPath(projectId)}/events/${eventId}`);

export type Process = { id: string; name: string; description: string };

/** A process runs on exactly one service (spec 10.0.0); its routes hang under it. */
export type ProcessOwner = { serviceId: string };

const processesPath = (projectId: string, owner: ProcessOwner) => `${servicesPath(projectId)}/${owner.serviceId}/processes`;

export const listProcesses = (backend: Backend, projectId: string, owner: ProcessOwner) =>
  get<Process[]>(backend, processesPath(projectId, owner));

export const listProjectProcesses = (backend: Backend, projectId: string) =>
  get<(Process & { serviceId: string })[]>(backend, `${projectPath(projectId)}/processes`);

export const createProcess = (
  backend: Backend,
  projectId: string,
  owner: ProcessOwner,
  input: { name: string; description: string },
) => backend.request<Process>('POST', processesPath(projectId, owner), input);

export const updateProcess = (
  backend: Backend,
  projectId: string,
  owner: ProcessOwner,
  processId: string,
  input: { name?: string; description?: string },
) => backend.request<Process>('PATCH', `${processesPath(projectId, owner)}/${processId}`, input);

export const canDeleteProcess = (backend: Backend, projectId: string, owner: ProcessOwner, processId: string) =>
  get<CanDelete>(backend, `${processesPath(projectId, owner)}/${processId}/can-delete`);

export const deleteProcess = (backend: Backend, projectId: string, owner: ProcessOwner, processId: string) =>
  backend.request<{ success: boolean }>('DELETE', `${processesPath(projectId, owner)}/${processId}`);

export type CronJob = { id: string; name: string; description: string | null; schedule: string; timezone: string };

const cronJobsPath = (projectId: string) => `${projectPath(projectId)}/cron-jobs`;

export const listCronJobs = (backend: Backend, projectId: string) => get<CronJob[]>(backend, cronJobsPath(projectId));

export const createCronJob = (backend: Backend, projectId: string, input: { name: string; description?: string; schedule: string; timezone?: string }) =>
  backend.request<CronJob>('POST', cronJobsPath(projectId), input);

export const updateCronJob = (backend: Backend, projectId: string, cronJobId: string, input: { name?: string; description?: string; schedule?: string; timezone?: string }) =>
  backend.request<CronJob>('PATCH', `${cronJobsPath(projectId)}/${cronJobId}`, input);

export const canDeleteCronJob = (backend: Backend, projectId: string, cronJobId: string) =>
  get<CanDelete>(backend, `${cronJobsPath(projectId)}/${cronJobId}/can-delete`);

export const deleteCronJob = (backend: Backend, projectId: string, cronJobId: string) =>
  backend.request<{ success: boolean }>('DELETE', `${cronJobsPath(projectId)}/${cronJobId}`);

export const deleteEnvironmentVariable = (
  backend: Backend,
  projectId: string,
  variableId: string,
) => backend.request<{ success: boolean }>('DELETE', `${variablesPath(projectId)}/${variableId}`);
const pluginsPath = (projectId: string) => `${projectPath(projectId)}/plugins`;

export type PluginConfig = {
  options?: Record<string, boolean | number | string | string[] | { name: string; serviceIds: string[] }[] | { name: string; databaseIds: string[] }[]>;
  rules?: Record<string, 'off' | 'warn' | 'error'>;
};

export type PluginInstallation = {
  pluginId: string;
  version: string;
  enabled: boolean;
  serviceIds: string[];
  config?: PluginConfig;
  // Per-service deltas over config, keyed by service id.
  serviceConfig?: Record<string, PluginConfig>;
  // Cron jobs the plugin runs; empty or absent means none chosen.
  cronJobIds?: string[];
  // Databases a persistence plugin serves; empty or absent means every database of its kind.
  databaseIds?: string[];
  // External tools the plugin is installed on; empty or absent means none chosen.
  toolIds?: string[];
  // Hard dependencies the same toggle enabled along with the plugin.
  alsoEnabled?: string[];
  // The namespace's current address plus the name, resolved by project-service; absent when it could not say.
  pluginPath?: string;
};

// A pin at rest: the namespace uuid, a slash and the plugin name.
const PIN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z][a-z0-9-]*$/;

type PluginNames = { toPin: (id: string) => string | undefined; toPath: (pin: string) => string };

// project-service speaks pins, people and agents speak paths; the catalog is the dictionary between them.
const buildPluginNames = (catalog: CatalogManifest[]): PluginNames => {
  const pinByPath = new Map(catalog.flatMap((entry) => (entry.path && entry.artifactId ? [[entry.path, entry.artifactId] as const] : [])));
  const pathByPin = new Map(catalog.flatMap((entry) => (entry.path && entry.artifactId ? [[entry.artifactId, entry.path] as const] : [])));
  return {
    toPin: (id) => (PIN_PATTERN.test(id) ? id : pinByPath.get(id)),
    // A pin the catalog does not list (a withdrawn plugin) stays as it is.
    toPath: (pin) => pathByPin.get(pin) ?? pin,
  };
};

// The path project-service resolved wins over the catalog's: it also covers a plugin the catalog does not list.
const showPaths = ({ pluginPath, ...installation }: PluginInstallation, names: PluginNames): PluginInstallation => ({
  ...installation,
  pluginId: pluginPath ?? names.toPath(installation.pluginId),
  ...(installation.alsoEnabled ? { alsoEnabled: installation.alsoEnabled.map(names.toPath) } : {}),
});

// The names are for reading only: a catalog that cannot be read leaves the pins as they are.
const readCatalogSoftly = (backend: Backend): Promise<CatalogManifest[]> =>
  backend.pluginService ? backend.pluginService.request<CatalogManifest[]>('GET', '/catalog').catch(() => []) : Promise.resolve([]);

export const listPlugins = async (backend: Backend, projectId: string): Promise<PluginInstallation[]> => {
  const installations = await get<PluginInstallation[]>(backend, pluginsPath(projectId));
  const names = buildPluginNames(await readCatalogSoftly(backend));
  return installations.map((installation) => showPaths(installation, names));
};

// A plugin path keeps its slashes in the URL; only each segment is encoded.
const buildPluginRoute = (pin: string): string => pin.split('/').map(encodeURIComponent).join('/');

// The pin of an installation of this project, named by its path or by the pin itself.
const findInstalledPin = async (backend: Backend, projectId: string, id: string): Promise<string | undefined> => {
  const installations = await get<PluginInstallation[]>(backend, pluginsPath(projectId));
  return installations.find((entry) => entry.pluginPath === id || entry.pluginId === id)?.pluginId;
};

export const updatePlugin = async (
  backend: Backend,
  projectId: string,
  pluginId: string,
  input: {
    enabled?: boolean;
    version?: string;
    serviceIds?: string[];
    cronJobIds?: string[];
    databaseIds?: string[];
    toolIds?: string[];
    config?: PluginConfig;
    serviceConfig?: Record<string, PluginConfig>;
  },
): Promise<PluginInstallation> => {
  // A pin needs no dictionary to be sent; a path does, and its lookup must not fail quietly.
  const catalog = PIN_PATTERN.test(pluginId)
    ? await readCatalogSoftly(backend)
    : await getPluginService(backend).request<CatalogManifest[]>('GET', '/catalog');
  const names = buildPluginNames(catalog);
  // Switching off needs no catalog: a withdrawn plugin is found among the project's own installations by its path.
  const pin = names.toPin(pluginId) ?? (input.enabled === false ? await findInstalledPin(backend, projectId, pluginId) : undefined);
  if (!pin) throw new GenaraApiError(404, `no plugin "${pluginId}" in the catalog — call list_catalog_plugins for the ids`);
  const installation = await backend.request<PluginInstallation>('PATCH', `${pluginsPath(projectId)}/${buildPluginRoute(pin)}`, input);
  return showPaths(installation, names);
};

export type RemovedPlugin = { pluginId: string; version: string; alsoDisabled: string[] };

// Removing works on what the project holds, so a withdrawn plugin is found among its installations like for switching off.
export const removePlugin = async (backend: Backend, projectId: string, pluginId: string): Promise<RemovedPlugin> => {
  const names = buildPluginNames(await readCatalogSoftly(backend));
  const pin = names.toPin(pluginId) ?? (await findInstalledPin(backend, projectId, pluginId));
  if (!pin) throw new GenaraApiError(404, `no plugin "${pluginId}" in this project — call list_plugins for the ids`);
  const removed = await backend.request<RemovedPlugin>('DELETE', `${pluginsPath(projectId)}/${buildPluginRoute(pin)}`);
  return { pluginId: names.toPath(removed.pluginId), version: removed.version, alsoDisabled: (removed.alsoDisabled ?? []).map(names.toPath) };
};

type CatalogOption = {
  key: string;
  kind: string;
  default: unknown;
  min?: number;
  max?: number;
  maxEntries?: number;
  maxGroups?: number;
  of?: string;
  pattern?: string;
  maxLength?: number;
  values?: { value: string }[];
};

// plugin-service stores two manifest shapes: v1 keeps options and rules top-level, v2 under contributes.
export type CatalogManifest = {
  id: string;
  // The namespace path (genara/zod) and the stored pin (<namespaceId>/<name>); the id above is the manifest's own.
  path?: string;
  artifactId?: string;
  name?: string;
  displayName?: string;
  description: string;
  version?: string;
  options?: CatalogOption[];
  rules?: { id: string; default: string }[];
  contributes?: {
    options?: CatalogOption[];
    rules?: { id: string; default: string }[];
    jobRuntimes?: { id: string; name: string; description: string; default?: boolean }[];
    persistence?: { id: string; scope: string; binding: string; name: string }[];
    externalTool?: { name: string; description: string; endpoints?: { key: string; name: string; description?: string }[] };
  };
  deprecationNote?: string | null;
};

export type CatalogPlugin = {
  id: string;
  name: string;
  description: string;
  version?: string;
  deprecated?: string;
  options: {
    key: string;
    type: string;
    default: unknown;
    min?: number;
    max?: number;
    maxEntries?: number;
    maxGroups?: number;
    of?: string;
    pattern?: string;
    maxLength?: number;
    values?: string[];
  }[];
  rules: { id: string; default: string }[];
  // How the plugin runs a job of the spec; absent for a plugin that runs none.
  jobRuntimes?: { id: string; name: string; description: string; default?: true }[];
  // The database engines the plugin offers; absent for a plugin that stores nothing.
  engines?: { id: string; name: string; kind: string; binding: string }[];
  // Set on a plugin for an external tool: the tool it is installed on and the endpoints (by key) an arrow may name.
  externalTool?: { name: string; description: string; endpoints?: { key: string; name: string; description?: string }[] };
};

const getPluginService = (backend: Backend) => {
  if (!backend.pluginService) throw new GenaraApiError(503, 'this deployment has no route to plugin-service');
  return backend.pluginService;
};

// Only what the model needs to choose and configure: no labels, docs or paths.
export const buildCatalogPlugin = (manifest: CatalogManifest): CatalogPlugin => ({
  id: manifest.path ?? manifest.id,
  name: manifest.displayName ?? manifest.name ?? manifest.id,
  description: manifest.description,
  ...(manifest.version ? { version: manifest.version } : {}),
  ...(manifest.deprecationNote ? { deprecated: manifest.deprecationNote } : {}),
  options: (manifest.contributes?.options ?? manifest.options ?? []).map(
    ({ key, kind, default: fallback, min, max, maxEntries, maxGroups, of, pattern, maxLength, values }) => ({
      key,
      type: kind,
      default: fallback,
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      ...(maxEntries === undefined ? {} : { maxEntries }),
      ...(maxGroups === undefined ? {} : { maxGroups }),
      ...(of === undefined ? {} : { of }),
      ...(pattern === undefined ? {} : { pattern }),
      ...(maxLength === undefined ? {} : { maxLength }),
      ...(values ? { values: values.map((entry) => entry.value) } : {}),
    }),
  ),
  rules: (manifest.contributes?.rules ?? manifest.rules ?? []).map(({ id, default: fallback }) => ({ id, default: fallback })),
  ...(manifest.contributes?.jobRuntimes?.length
    ? { jobRuntimes: manifest.contributes.jobRuntimes.map(({ id, name, description, default: fallback }) => ({ id, name, description, ...(fallback ? { default: true as const } : {}) })) }
    : {}),
  ...(manifest.contributes?.externalTool ? { externalTool: manifest.contributes.externalTool } : {}),
  ...(manifest.contributes?.persistence?.length
    ? { engines: manifest.contributes.persistence.map(({ id, name, scope, binding }) => ({ id, name, kind: scope, binding })) }
    : {}),
});

export const listCatalogPlugins = async (backend: Backend): Promise<CatalogPlugin[]> =>
  (await getPluginService(backend).request<CatalogManifest[]>('GET', '/catalog')).map(buildCatalogPlugin);

type PluginVersionRow = { version: string; publishedAt: string; yanked: boolean; deprecationNote: string | null };

export type PluginVersion = { version: string; published: string; yanked?: true; deprecationNote?: string };

// The API names a plugin by its path (genara/zod); the registry's route takes the namespace id and the name, so the registry's lookup route joins them.
export const listPluginVersions = async (backend: Backend, pluginId: string): Promise<PluginVersion[]> => {
  const registry = getPluginService(backend);
  // Not the catalog: it hides a plugin whose versions are all yanked, and those are what this call is for.
  const { artifactId } = await registry.request<{ artifactId: string }>('GET', `/artifact-lookup?path=${encodeURIComponent(pluginId)}`);
  const slash = artifactId.indexOf('/');
  if (slash <= 0) {
    throw new GenaraApiError(404, `no plugin "${pluginId}" in the registry — call list_catalog_plugins for the ids`);
  }
  const route = `/artifacts/${encodeURIComponent(artifactId.slice(0, slash))}/${encodeURIComponent(artifactId.slice(slash + 1))}`;
  // Absent yanked/deprecationNote mean "no": a plugin has dozens of versions and each key is a token.
  return (await registry.request<PluginVersionRow[]>('GET', route)).map((row) => ({
    version: row.version,
    published: row.publishedAt.slice(0, 10),
    ...(row.yanked ? { yanked: true as const } : {}),
    ...(row.deprecationNote ? { deprecationNote: row.deprecationNote } : {}),
  }));
};

const getHistory = (backend: Backend) => {
  if (!backend.history) throw new GenaraApiError(503, 'this deployment has no route to history-service');
  return backend.history;
};

export const HISTORY_ENTITY_TYPES = [
  'SERVICE', 'ENDPOINT', 'DATA_TYPE', 'PROJECT', 'ENVIRONMENT_VARIABLE', 'RELATION', 'TABLE', 'COLLECTION',
  'DATABASE', 'EXTERNAL_TOOL', 'ENUM', 'EVENT', 'PROCESS', 'CRON_JOB', 'WORKFLOW', 'PLUGIN',
] as const;

export type HistoryEntityType = (typeof HISTORY_ENTITY_TYPES)[number];

type HistoryRow = {
  entityType: string;
  entityId: string;
  entityName?: string | null;
  version: number;
  action: string;
  actorId?: string | null;
  personalAccessToken?: string | null;
  description?: string;
  diff?: unknown;
  revertedToVersion?: number | null;
  createdAt: string;
  state?: unknown;
};

export type HistoryEntry = {
  entityType: string;
  entityId: string;
  entityName?: string;
  version: number;
  action: string;
  actorId?: string;
  viaToken?: string;
  description?: string;
  diff?: unknown;
  revertedToVersion?: number;
  createdAt: string;
};

// Absent keys mean "none": a feed holds up to 500 rows and every null is a token.
const buildHistoryEntry = (row: HistoryRow): HistoryEntry => ({
  entityType: row.entityType,
  entityId: row.entityId,
  ...(row.entityName ? { entityName: row.entityName } : {}),
  version: row.version,
  action: row.action,
  ...(row.actorId ? { actorId: row.actorId } : {}),
  ...(row.personalAccessToken ? { viaToken: row.personalAccessToken } : {}),
  ...(row.description ? { description: row.description } : {}),
  ...(row.diff ? { diff: row.diff } : {}),
  ...(row.revertedToVersion ? { revertedToVersion: row.revertedToVersion } : {}),
  createdAt: row.createdAt,
});

export type HistoryFilter = { entityType?: HistoryEntityType; entityId?: string; actorId?: string; limit?: number };

const buildQuery = (params: Record<string, string | number | undefined>): string =>
  Object.entries(params)
    .filter((pair): pair is [string, string | number] => pair[1] !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');

export const listHistory = async (backend: Backend, projectId: string, filter: HistoryFilter): Promise<HistoryEntry[]> =>
  (await getHistory(backend).request<HistoryRow[]>('GET', `/feed?${buildQuery({ projectId, ...filter })}`)).map(buildHistoryEntry);

export const listVersions = async (
  backend: Backend,
  projectId: string,
  entityType: HistoryEntityType,
  entityId: string,
): Promise<HistoryEntry[]> =>
  (await getHistory(backend).request<HistoryRow[]>('GET', `/versions?${buildQuery({ projectId, entityType, entityId })}`)).map(
    (row) => buildHistoryEntry({ ...row, diff: undefined }),
  );

export const getVersion = async (
  backend: Backend,
  projectId: string,
  entityType: HistoryEntityType,
  entityId: string,
  version: number,
): Promise<HistoryEntry & { state: unknown }> => {
  const row = await getHistory(backend).request<HistoryRow>('GET', `/version?${buildQuery({ projectId, entityType, entityId, version })}`);
  return { ...buildHistoryEntry(row), state: row.state ?? null };
};

export type RestoreResult = { entityType: string; entityId: string; restoredFromVersion: number; newVersion: number };

export const restoreVersion = async (
  backend: Backend,
  projectId: string,
  entityType: HistoryEntityType,
  entityId: string,
  version: number,
): Promise<RestoreResult> => {
  const { entityType: type, entityId: id, restoredFromVersion, newVersion } = await getHistory(backend).request<RestoreResult>(
    'POST',
    `/${projectId}/history/${entityType}/${encodeURIComponent(entityId)}/restore`,
    { version },
  );
  return { entityType: type, entityId: id, restoredFromVersion, newVersion };
};

export type ExportStatus = 'queued' | 'running' | 'ready' | 'failed' | 'cancelled';

export type ExportRun = {
  id: string;
  projectId: string;
  status: ExportStatus;
  phase?: string;
  filename?: string;
  byteSize?: number;
  errorCode?: string;
  startedAt: string;
  finishedAt?: string;
  /** What the plugins logged, kept for an hour after a finished run (code-generator-service). */
  runOutput?:
    | { state: 'available'; logs: Record<string, string[]>; crashed?: string; stderr?: string }
    | { state: 'expired' };
};

type ExportHistoryPage = { runs: { id: string; fileCount?: number }[] };

const getCodegen = (backend: Backend) => {
  if (!backend.codegen) throw new GenaraApiError(503, 'this deployment has no route to code-generator-service');
  return backend.codegen;
};

// No `github` in the body: this lane only packages a ZIP (operator decision 2026-10-02).
export const startExport = async (backend: Backend, projectId: string) =>
  getCodegen(backend).request<{ exportId: string; status: ExportStatus }>('POST', `${projectPath(projectId)}/export`, {});

export const getExport = async (backend: Backend, exportId: string) =>
  getCodegen(backend).request<ExportRun>('GET', `/exports/${encodeURIComponent(exportId)}`);

export const exportFileCount = async (backend: Backend, projectId: string, exportId: string) => {
  const page = await getCodegen(backend).request<ExportHistoryPage>('GET', `${projectPath(projectId)}/exports?limit=20`);
  return page.runs.find((run) => run.id === exportId)?.fileCount;
};

