export const PROJECT_NAME = "Genara";

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "HEAD",
] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
export type ServiceType = "REST" | "GRAPHQL" | "GRPC" | "WEBSOCKET";

// The providers auth-service can sign in with; GitHub joins once it is built.
export type SocialProvider = "google" | "keycloak" | "github";

export const API_ENDPOINTS = {
  PROJECT: {
    CREATE: "/",
    IMPORT: "/import",
    LIST: "/",
    GET: (id: string) => `/${id}`,
    DELETE: (id: string) => `/${id}`,
    BY_SLUG: (slug: string) => `/by-slug/${encodeURIComponent(slug)}`,
    SLUG: (projectId: string) => `/${projectId}/slug`,
    // project-service's undelete (clears deletedAt), not history-service's version restore.
    RESTORE: (projectId: string) => `/${projectId}/restore`,
    DUPLICATE: (projectId: string) => `/${projectId}/duplicate`,
    TRASH: "/trash",
    DEFAULTS: "/defaults",
    PURGE: (projectId: string) => `/${projectId}/purge`,
    UPDATE: (id: string) => `/${id}`,
    SLUG_AVAILABILITY: (id: string) => `/${id}/slug-availability`,
  },
  // Readable views of the one connection graph: deleting a flow or an edge takes no access away.
  FLOWS: {
    LIST: (projectId: string) => `/${projectId}/flows`,
    ITEM: (projectId: string, id: string) => `/${projectId}/flows/${id}`,
    PALETTE: (projectId: string) => `/${projectId}/flows/palette`,
    // The saved canvas as a Yjs state, base64 in json.
    STATE: (projectId: string, id: string) => `/${projectId}/flows/${id}/state`,
    // Saving creates the connections its new edges stand for.
    CANVAS: (projectId: string, id: string) => `/${projectId}/flows/${id}/canvas`,
    LAYOUT: (projectId: string, id: string) => `/${projectId}/flows/${id}/layout`,
    CONNECTIONS: (projectId: string, id: string) => `/${projectId}/flows/${id}/connections`,
    CONNECTION: (projectId: string, id: string, connectionId: string) => `/${projectId}/flows/${id}/connections/${connectionId}`,
  },
  // The one graph that holds all access.
  CONNECTIONS: {
    LIST: (projectId: string) => `/${projectId}/connections`,
    ITEM: (projectId: string, id: string) => `/${projectId}/connections/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/connections/${id}/can-delete`,
    GRANT_ALL: (projectId: string) => `/${projectId}/connections/grant-all`,
    REVOKE_ALL: (projectId: string) => `/${projectId}/connections/revoke-all`,
    SERVICE_DEPENDENCIES: (projectId: string) => `/${projectId}/connections/service-dependencies`,
  },
  ACTORS: {
    LIST: (projectId: string) => `/${projectId}/actors`,
    ITEM: (projectId: string, id: string) => `/${projectId}/actors/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/actors/${id}/can-delete`,
  },
  WORKLOADS: {
    LIST: (projectId: string) => `/${projectId}/workloads`,
    ITEM: (projectId: string, id: string) => `/${projectId}/workloads/${id}`,
  },
  // history-service's own base URL; projectId/entityType/entityId travel as query params.
  HISTORY: {
    FEED: "/feed",
    VERSIONS: "/versions",
    RESTORE: (projectId: string, entityType: "EVENT" | "FUNCTION" | "CRON_JOB" | "FLOW" | "CONNECTION" | "ACTOR" | "WORKLOAD" | "COLLECTION" | "EXTERNAL_TOOL" | "ENUM", id: string) =>
      `/${projectId}/history/${entityType}/${id}/restore`,
  },
  SERVICES: {
    LIST: (projectId: string) => `/${projectId}/services`,
    GET: (projectId: string, id: string) => `/${projectId}/services/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/services/${id}/can-delete`,
    CREATE: (projectId: string) => `/${projectId}/services`,
    UPDATE: (projectId: string, id: string) => `/${projectId}/services/${id}`,
    DELETE: (projectId: string, id: string) => `/${projectId}/services/${id}`,
    DUPLICATE: (projectId: string, id: string) => `/${projectId}/services/${id}/duplicate`,
    RESTORE: (projectId: string, id: string) =>
      `/${projectId}/history/SERVICE/${id}/restore`,
  },
  // Database model (spec 9.4.0): a table belongs to one service, its logical database.
  // Who uses a database comes from its connections.
  RESOURCES: {
    LIST: (projectId: string, kind: "databases") => `/${projectId}/${kind}`,
    ITEM: (projectId: string, kind: "databases", id: string) => `/${projectId}/${kind}/${id}`,
    RESTORE: (projectId: string, kind: "databases", id: string) =>
      `/${projectId}/history/DATABASE/${id}/restore`,
    CAN_DELETE: (projectId: string, kind: "databases", id: string) => `/${projectId}/${kind}/${id}/can-delete`,
  },
  COLLECTIONS: {
    LIST: (projectId: string) => `/${projectId}/collections`,
    ITEM: (projectId: string, id: string) => `/${projectId}/collections/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/collections/${id}/can-delete`,
  },
  TABLES: {
    LIST: (projectId: string) => `/${projectId}/tables`,
    DESIGN_HINTS: (projectId: string) => `/${projectId}/tables/design-hints`,
    ITEM: (projectId: string, id: string) => `/${projectId}/tables/${id}`,
    RESTORE: (projectId: string, id: string) => `/${projectId}/history/TABLE/${id}/restore`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/tables/${id}/can-delete`,
  },
  EXTERNAL_TOOLS: {
    LIST: (projectId: string) => `/${projectId}/external-tools`,
    ITEM: (projectId: string, id: string) => `/${projectId}/external-tools/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/external-tools/${id}/can-delete`,
  },
  ENUMS: {
    LIST: (projectId: string) => `/${projectId}/enums`,
    ITEM: (projectId: string, id: string) => `/${projectId}/enums/${id}`,
  },
  DATA_TYPES: {
    LIST: (projectId: string) => `/${projectId}/data-types`,
    REFERENCES: (projectId: string) => `/${projectId}/data-types/references`,
    GET: (projectId: string, id: string) => `/${projectId}/data-types/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/data-types/${id}/can-delete`,
    CREATE: (projectId: string) => `/${projectId}/data-types`,
    UPDATE: (projectId: string, id: string) => `/${projectId}/data-types/${id}`,
    DELETE: (projectId: string, id: string) => `/${projectId}/data-types/${id}`,
    RESTORE: (projectId: string, id: string) =>
      `/${projectId}/history/DATA_TYPE/${id}/restore`,
  },
  RULE_SETS: {
    LIST: (projectId: string) => `/${projectId}/rule-sets`,
    ONE: (projectId: string, id: string) => `/${projectId}/rule-sets/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/rule-sets/${id}/can-delete`,
    FIELDS: (projectId: string, id: string) => `/${projectId}/rule-sets/${id}/fields`,
    FIELD: (projectId: string, id: string, fieldId: string) =>
      `/${projectId}/rule-sets/${id}/fields/${fieldId}`,
  },
  EVENTS: {
    LIST: (projectId: string) => `/${projectId}/events`,
    GET: (projectId: string, id: string) => `/${projectId}/events/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/events/${id}/can-delete`,
    CREATE: (projectId: string) => `/${projectId}/events`,
    UPDATE: (projectId: string, id: string) => `/${projectId}/events/${id}`,
    DELETE: (projectId: string, id: string) => `/${projectId}/events/${id}`,
  },
  CRON_JOBS: {
    LIST: (projectId: string) => `/${projectId}/cron-jobs`,
    ONE: (projectId: string, id: string) => `/${projectId}/cron-jobs/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/cron-jobs/${id}/can-delete`,
  },
  // Flat: a function names its service in the body, the list filters by ?serviceId=.
  FUNCTIONS: {
    LIST: (projectId: string) => `/${projectId}/functions`,
    ITEM: (projectId: string, id: string) => `/${projectId}/functions/${id}`,
    CAN_DELETE: (projectId: string, id: string) => `/${projectId}/functions/${id}/can-delete`,
  },
  PREDEFINED_DATA_TYPES: {
    LIST: "/predefined-data-types",
  },
  ENVIRONMENT_VARIABLES: {
    LIST: (projectId: string) => `/${projectId}/variables`,
    GET: (projectId: string, id: string) => `/${projectId}/variables/${id}`,
    CREATE: (projectId: string) => `/${projectId}/variables`,
    UPDATE: (projectId: string, id: string) => `/${projectId}/variables/${id}`,
    DELETE: (projectId: string, id: string) => `/${projectId}/variables/${id}`,
    IMPORT: (projectId: string) => `/${projectId}/variables/import`,
    RESTORE: (projectId: string, id: string) =>
      `/${projectId}/history/ENVIRONMENT_VARIABLE/${id}/restore`,
  },
  ENDPOINTS: {
    LIST: (projectId: string, serviceId: string) =>
      `/${projectId}/services/${serviceId}/endpoints`,
    GET: (projectId: string, serviceId: string, id: string) =>
      `/${projectId}/services/${serviceId}/endpoints/${id}`,
    CAN_DELETE: (projectId: string, serviceId: string, id: string) =>
      `/${projectId}/services/${serviceId}/endpoints/${id}/can-delete`,
    LINEAGE: (projectId: string, serviceId: string, id: string) =>
      `/${projectId}/services/${serviceId}/endpoints/${id}/lineage`,
    CREATE: (projectId: string, serviceId: string) =>
      `/${projectId}/services/${serviceId}/endpoints`,
    UPDATE: (projectId: string, serviceId: string, id: string) =>
      `/${projectId}/services/${serviceId}/endpoints/${id}`,
    DELETE: (projectId: string, serviceId: string, id: string) =>
      `/${projectId}/services/${serviceId}/endpoints/${id}`,
    RESTORE: (projectId: string, id: string) =>
      `/${projectId}/history/ENDPOINT/${id}/restore`,
  },
  PLUGINS: {
    OVERVIEW: (projectId: string) => `/${projectId}/plugins`,
    ONE: (projectId: string, pluginId: string) => `/${projectId}/plugins/${pluginId}`,
  },
  // Deliberately without a project: a preview renders the catalog's demo spec, same for everyone.
  // `pin` is <namespaceId>/<name>.
  PLUGIN_PREVIEW: (pin: string) => `/plugins/${pin}/preview`,
  EXPORT: {
    START_PROJECT: (projectId: string) => `/${projectId}/export`,
    // Dev only: absent from a production backend (code-generator-service export.module.ts).
    INSTANT_PROJECT: (projectId: string) => `/${projectId}/export/instant`,
    LIST: "/exports",
    // Every export of this project (90 days), not just the caller's own runs.
    HISTORY: (projectId: string) => `/${projectId}/exports`,
    STATUS: (exportId: string) => `/exports/${exportId}`,
    // Renders nothing; tells a stale "ready" export from a current one.
  },
  SEARCH: {
    QUERY: (projectId: string) => `/${projectId}/search`,
  },
};

// Mirrors PROJECT_TEMPLATE_IDS in project-service; "blank" means no template at all.
export const PROJECT_TEMPLATES = [
  {
    id: "blank",
    name: "Blank",
    desc: "Nothing but the project itself",
  },
  {
    id: "portfolio-pulse",
    name: "Portfolio Pulse",
    desc: "Quarterly portfolio numbers, chased and aggregated",
  },
] as const;

export const ARCHITECTURES = [
  {
    id: "microservice",
    name: "Microservice",
  },
  {
    id: "monolith",
    name: "Monolith",
  },
  {
    id: "serverless",
    name: "Serverless",
  },
  {
    id: "event-driven",
    name: "Event-Driven",
  },
] as const;


//TODO: improve universal usage, maybe grab supported langs from backend
