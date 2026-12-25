export type ProjectResponse = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  architecture: string;
  /** The folder the project renders into. */
  folder?: string;
  tags?: string[];
  // Only the list carries these four.
  serviceCount?: number;
  endpointCount?: number;
  pluginIds?: string[];
  createdAt: string;
  updatedAt: string;
};

export type TrashedProject = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  architecture: string;
  deletedAt: string;
  // When the grace period ends and the project is gone for good.
  purgeAt: string;
};

export type ProjectBySlug = {
  projectId: string;
  slug: string;
};

export type FindProjectsResponse = {
  data: ProjectResponse[];
  // Over every project the caller can open, not just the filtered page.
  facets?: { tags: string[]; pluginIds: string[] };
  total: number;
  page: number;
  limit: number;
};

export type ActivityAction = "CREATED" | "UPDATED" | "DELETED" | "REVERTED" | "DUPLICATED";
export type ActivityEntityType =
  | "SERVICE"
  | "ENDPOINT"
  | "DATA_TYPE"
  | "PROJECT"
  | "ENVIRONMENT_VARIABLE"
  | "RELATION"
  | "TABLE"
  | "COLLECTION"
  | "DATABASE"
  | "EXTERNAL_TOOL"
  | "ENUM"
  | "EVENT"
  | "FUNCTION"
  | "CRON_JOB"
  | "FLOW"
  | "CONNECTION"
  | "ACTOR"
  | "WORKLOAD"
  | "PLUGIN";
export type FieldDiff = Record<string, { from: unknown; to: unknown }>;

export type DiffLine = {
  field: string;
  kind: "add" | "remove" | "change";
  from: unknown;
  to: unknown;
};

export type ActivityFeedEntry = {
  id: string;
  projectId: string;
  entityType: ActivityEntityType;
  entityId: string;
  entityName: string;
  version: number;
  action: ActivityAction;
  actorId: string | null;
  // PAT the change came through (e.g. an MCP client's); null = a person in the browser.
  personalAccessToken: string | null;
  description: string;
  diff: FieldDiff | null;
  revertedToVersion: number | null;
  correlationId: string | null;
  createdAt: string;
};

export type ActivityFilters = {
  entityType?: ActivityEntityType;
  entityId?: string;
  actorId?: string;
  limit?: number;
};

// `state` is the entity at that version (null = it did not exist / was deleted).
export type EntityVersion = {
  id: string;
  projectId: string;
  entityType: ActivityEntityType;
  entityId: string;
  version: number;
  state: Record<string, unknown> | null;
  action: ActivityAction;
  actorId: string | null;
  personalAccessToken: string | null;
  createdAt: string;
};

export type RestoreResult = {
  entityType: ActivityEntityType;
  entityId: string;
  restoredFromVersion: number;
  newVersion: number;
  state: Record<string, unknown> | null;
};

// A namespace without a recycle bin purges at once and says so.
export type DeleteProjectResult = { purged: boolean };
