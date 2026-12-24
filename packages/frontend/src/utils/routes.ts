// Branded project slug: the route segment after /project/.
export type ProjectRef = string & { readonly __projectRef: unique symbol };

export const projectRef = (slug: string): ProjectRef => encodeURIComponent(slug) as ProjectRef;

export const ROUTES = {
  home: "/",
  projects: "/projects",
  project: (ref: ProjectRef) => `/project/${ref}`,

  projectOverview: (ref: ProjectRef) => `/project/${ref}`,
  projectDataTypes: (ref: ProjectRef) => `/project/${ref}/data-types`,
  projectDatabases: (ref: ProjectRef) => `/project/${ref}/databases`,
  projectDatabase: (ref: ProjectRef, databaseId: string) =>
    `/project/${ref}/databases/${encodeURIComponent(databaseId)}`,
  projectDataTypeDetail: (ref: ProjectRef, dataTypeId: string) =>
    `/project/${ref}/data-type/${encodeURIComponent(dataTypeId)}`,
  projectServices: (ref: ProjectRef) => `/project/${ref}/services`,
  projectService: (ref: ProjectRef, serviceId: string) => `/project/${ref}/services/${encodeURIComponent(serviceId)}`,
  projectEndpoints: (ref: ProjectRef) => `/project/${ref}/endpoints`,
  projectEvents: (ref: ProjectRef) => `/project/${ref}/events`,
  projectTools: (ref: ProjectRef) => `/project/${ref}/tools`,
  projectTool: (ref: ProjectRef, toolId: string) => `/project/${ref}/tools/${encodeURIComponent(toolId)}`,
  projectEnums: (ref: ProjectRef) => `/project/${ref}/data-types?tab=enums`,
  projectFunctions: (ref: ProjectRef) => `/project/${ref}/functions`,
  projectFlows: (ref: ProjectRef) => `/project/${ref}/flows`,
  projectFlow: (ref: ProjectRef, flowId: string) => `/project/${ref}/flows/${encodeURIComponent(flowId)}`,
  projectEnvironmentVariables: (ref: ProjectRef) => `/project/${ref}/variables`,
  projectEnvironmentVariablesImport: (ref: ProjectRef) => `/project/${ref}/variables/import`,
  projectEnvironmentVariable: (ref: ProjectRef, key: string) =>
    `/project/${ref}/variables/${encodeURIComponent(key)}`,
  projectConnections: (ref: ProjectRef) => `/project/${ref}/connections`,
  projectActors: (ref: ProjectRef) => `/project/${ref}/connections?tab=actors`,
  projectWorkloads: (ref: ProjectRef) => `/project/${ref}/workloads`,
  projectExport: (ref: ProjectRef) => `/project/${ref}/export`,
  projectDeployment: (ref: ProjectRef) => `/project/${ref}/deployment`,
  projectInfrastructure: (ref: ProjectRef) => `/project/${ref}/infrastructure`,
  projectHistory: (ref: ProjectRef) => `/project/${ref}/history`,
  projectHistoryChange: (ref: ProjectRef, changeId: string) =>
    `/project/${ref}/history/${encodeURIComponent(changeId)}`,
  projectHistoryCompare: (ref: ProjectRef) => `/project/${ref}/history/compare`,
  projectSettings: (ref: ProjectRef) => `/project/${ref}/settings`,
  projectPlugins: (ref: ProjectRef) => `/project/${ref}/plugins`,
  projectPluginsBrowse: (ref: ProjectRef, filter: { category?: string; framework?: string }) => {
    const query = new URLSearchParams({ view: "browse" });
    if (filter.category) query.set("category", filter.category);
    if (filter.framework) query.set("framework", filter.framework);
    return `/project/${ref}/plugins?${query.toString()}`;
  },
  projectPlugin: (ref: ProjectRef, pluginId: string) =>
    `/project/${ref}/plugins/${encodeURIComponent(pluginId)}`,
};

export { useAppRouter } from "./router";
