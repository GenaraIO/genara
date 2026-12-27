// Optional: a query whose id is still resolving stays disabled but needs a buildable key.
type ProjectId = string | undefined;
export const qk = {
  modelConnection: ["modelConnection"] as const,
  projects: ["projects"] as const,
  projectPages: (search: string, tags: string[], pluginIds: string[], sort?: string) =>
    ["projects", "pages", search, tags, pluginIds, sort ?? null] as const,
  // Keyed by slug: resolving it is the one step that happens before an id exists.
  projectBySlug: (projectSlug: string) => ["projectBySlug", projectSlug] as const,
  project: (projectId: string) => ["projects", projectId] as const,
  services: (projectId: ProjectId) => ["services", projectId] as const,
  service: (projectId: ProjectId, serviceId: string) =>
    ["services", projectId, serviceId] as const,
  dataTypes: (projectId: ProjectId) => ["dataTypes", projectId] as const,
  tables: (projectId: ProjectId) => ["tables", projectId] as const,
  collections: (projectId: ProjectId) => ["collections", projectId] as const,
  resources: (projectId: ProjectId, kind: "databases") => ["resources", projectId, kind] as const,
  environmentVariables: (projectId: ProjectId) =>
    ["environmentVariables", projectId] as const,
  ruleSets: (projectId: ProjectId) => ["ruleSets", projectId] as const,
  // Under the data types prefix: every data type invalidation refreshes the picker too.
  ruleSetFieldCandidates: (projectId: ProjectId) => ["dataTypes", projectId, "ruleSetFields"] as const,
  dataTypeReferences: (projectId: ProjectId) =>
    ["dataTypeReferences", projectId] as const,
  endpoints: (projectId: ProjectId, serviceId: string) =>
    ["endpoints", projectId, serviceId] as const,
  endpointsPrefix: (projectId: string) => ["endpoints", projectId] as const,
  predefinedTypes: ["predefinedTypes"] as const,
  projectTrash: ["projectTrash"] as const,
  projectDefaults: ["projectDefaults"] as const,
  plugins: (projectId: string) => ["plugins", projectId] as const,
  // The catalog alone, shared by every project and by the import dialog, which has none yet.
  pluginCatalog: ["plugins", "catalog"] as const,
  pluginPreview: (pluginId: string) => ["plugins", "preview", pluginId] as const,
  pluginVersions: (pluginId: string) => ["plugins", "versions", pluginId] as const,
  pluginMaintainer: (pluginId: string) => ["plugins", "maintainer", pluginId] as const,
  pluginVersionManifest: (pluginId: string, version: string) => ["plugins", "manifest", pluginId, version] as const,
  flows: (projectId: ProjectId) => ["flows", projectId] as const,
  flowCanvas: (projectId: ProjectId, id: string) => ["flows", projectId, id, "canvas"] as const,
  // Outside the "flows" prefix: invalidating these must not refetch an open canvas state.
  flowPalette: (projectId: ProjectId) => ["flowPalette", projectId] as const,
  // Every connection list (all, of an element, of a flow) sits under this prefix.
  connections: (projectId: ProjectId) => ["connections", projectId] as const,
  connectionList: (projectId: ProjectId, filter: { of?: string; flow?: string; unflowed?: boolean }) =>
    ["connections", projectId, filter.of ?? null, filter.flow ?? null, filter.unflowed ?? false] as const,
  connectionCanDelete: (projectId: ProjectId, id: string) => ["connectionCanDelete", projectId, id] as const,
  serviceDependencies: (projectId: ProjectId) => ["serviceDependencies", projectId] as const,
  actors: (projectId: ProjectId) => ["actors", projectId] as const,
  actorCanDelete: (projectId: ProjectId, id: string) => ["actorCanDelete", projectId, id] as const,
  workloads: (projectId: ProjectId) => ["workloads", projectId] as const,
  projectActivityPrefix: (projectId: string) =>
    ["projectActivity", projectId] as const,
  projectActivity: (projectId: string, filters: Record<string, unknown>) =>
    ["projectActivity", projectId, filters] as const,
  serviceVersions: (projectId: string, id: string) =>
    ["serviceVersions", projectId, id] as const,
  dataTypeVersions: (projectId: string, id: string) =>
    ["dataTypeVersions", projectId, id] as const,
  endpointVersions: (projectId: string, id: string) =>
    ["endpointVersions", projectId, id] as const,
  search: (projectId: ProjectId, query: string) =>
    ["search", projectId, query] as const,
  dataTypeCanDeletePrefix: (projectId: ProjectId) => ["dataTypeCanDelete", projectId] as const,
  dataTypeCanDelete: (projectId: ProjectId, id: string) =>
    ["dataTypeCanDelete", projectId, id] as const,
  tableCanDeletePrefix: (projectId: ProjectId) => ["tableCanDelete", projectId] as const,
  tableCanDelete: (projectId: ProjectId, id: string) => ["tableCanDelete", projectId, id] as const,
  databaseCanDeletePrefix: (projectId: ProjectId) => ["databaseCanDelete", projectId] as const,
  databaseCanDelete: (projectId: ProjectId, id: string) => ["databaseCanDelete", projectId, id] as const,
  collectionCanDeletePrefix: (projectId: ProjectId) => ["collectionCanDelete", projectId] as const,
  collectionCanDelete: (projectId: ProjectId, id: string) => ["collectionCanDelete", projectId, id] as const,
  ruleSetCanDeletePrefix: (projectId: ProjectId) => ["ruleSetCanDelete", projectId] as const,
  ruleSetCanDelete: (projectId: ProjectId, id: string) => ["ruleSetCanDelete", projectId, id] as const,
  serviceCanDeletePrefix: (projectId: ProjectId) => ["serviceCanDelete", projectId] as const,
  serviceCanDelete: (projectId: ProjectId, id: string) =>
    ["serviceCanDelete", projectId, id] as const,
  endpointCanDeletePrefix: (projectId: ProjectId) => ["endpointCanDelete", projectId] as const,
  endpointCanDelete: (projectId: ProjectId, serviceId: string, id: string) =>
    ["endpointCanDelete", projectId, serviceId, id] as const,
  endpointLineage: (projectId: ProjectId, serviceId: string, id: string) =>
    ["endpointLineage", projectId, serviceId, id] as const,
  externalTools: (projectId: ProjectId) => ["external-tools", projectId] as const,
  enums: (projectId: ProjectId) => ["enums", projectId] as const,
  events: (projectId: ProjectId) => ["events", projectId] as const,
  eventCanDeletePrefix: (projectId: ProjectId) => ["eventCanDelete", projectId] as const,
  eventCanDelete: (projectId: ProjectId, id: string) => ["eventCanDelete", projectId, id] as const,
  // Prefix of every function list: the project's and each service's.
  functions: (projectId: ProjectId) => ["functions", projectId] as const,
  serviceFunctions: (projectId: ProjectId, serviceId: string) => ["functions", projectId, serviceId] as const,
  functionCanDeletePrefix: (projectId: ProjectId) => ["functionCanDelete", projectId] as const,
  functionCanDelete: (projectId: ProjectId, id: string) => ["functionCanDelete", projectId, id] as const,
  cronJobs: (projectId: ProjectId) => ["cronJobs", projectId] as const,
  cronJobCanDeletePrefix: (projectId: ProjectId) => ["cronJobCanDelete", projectId] as const,
  cronJobCanDelete: (projectId: ProjectId, id: string) => ["cronJobCanDelete", projectId, id] as const,
  // Shared, not private to features/export: plugin mutations must invalidate it.
  exportRuns: ["export-runs"] as const,
  exportRun: (exportId: string | undefined) => ["export-run", exportId] as const,
  exportHistory: (projectId: string, status: string, actor: string) =>
    ["export-history", projectId, status, actor] as const,
};
