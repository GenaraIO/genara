import { historyAxios, projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { apiErrorStatus } from "@/utils/apiError";
import type {
  ActivityFeedEntry,
  ActivityFilters,
  FindProjectsResponse,
  ProjectResponse,
  ProjectBySlug,
  RestoreResult,
  TrashedProject,
  DeleteProjectResult,
} from "./types";
import {
  CreateProjectInput,
  DuplicateProjectInput,
  duplicateProjectResponseSchema,
  duplicateProjectSchema,
  importProjectResponseSchema,
  type ImportedProject,
  ProjectUpdateInput,
  findProjectsResponseSchema,
  projectResponseSchema,
  projectSchema,
  projectDefaultsSchema,
  projectBySlugSchema,
  projectUpdateSchema,
  slugAvailabilitySchema,
  trashResponseSchema,
} from "@core/schemas/project";
import { parseResponse } from "@/api/parseResponse";
import { restoreVersionSchema } from "@core/schemas/common";

export const createProject = async (input: CreateProjectInput): Promise<ProjectResponse> => {
  const payload = projectSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.PROJECT.CREATE, payload);
  return parseResponse(projectResponseSchema, data, "POST /projects");
};

// Not projectSchema: the service validates the whole specification, caps and references included.
export const importProject = async (payload: unknown): Promise<ImportedProject> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.PROJECT.IMPORT, payload);
  return parseResponse(importProjectResponseSchema, data, "POST /projects/import");
};

export const getProjectBySlug = async (slug: string): Promise<ProjectBySlug> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.BY_SLUG(slug));
  return parseResponse(projectBySlugSchema, data, "GET /projects/by-slug");
};

// The server decides name and slug.
export const duplicateProject = async (projectId: string, input: DuplicateProjectInput) => {
  const payload = duplicateProjectSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.PROJECT.DUPLICATE(projectId), payload);
  return parseResponse(duplicateProjectResponseSchema, data, "POST /projects/:id/duplicate");
};

export const getProject = async (projectId: string): Promise<ProjectResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.GET(projectId));
  return parseResponse(projectResponseSchema, data, "GET /projects/:id");
};

export const PROJECT_PAGE_SIZE = 20;
// The backend caps one page at 100.
const MAX_PAGE_SIZE = 100;

// Mirrors project-service's PROJECT_LIST_SORTS.
export const PROJECT_LIST_SORTS = ["updated", "name", "created", "services", "endpoints"] as const;
export type ProjectListSort = (typeof PROJECT_LIST_SORTS)[number];

export type ProjectListFilters = {
  search?: string;
  tags?: string[];
  pluginIds?: string[];
  sort?: ProjectListSort;
};

export const getProjects = async (
  page = 1,
  limit = PROJECT_PAGE_SIZE,
  {
    search = "",
    tags = [],
    pluginIds = [],
    sort,
  }: ProjectListFilters = {},
): Promise<FindProjectsResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.LIST, {
    params: {
      page,
      limit,
      ...(search ? { search } : {}),
      ...(tags.length > 0 ? { tags: tags.join(",") } : {}),
      ...(pluginIds.length > 0 ? { plugins: pluginIds.join(",") } : {}),
      ...(sort ? { sort } : {}),
    },
  });
  return parseResponse(findProjectsResponseSchema, data, "GET /projects");
};

// For pickers and lookups that need every project: pages of 100 until `total` is reached.
export const getAllProjects = async (): Promise<FindProjectsResponse> => {
  const first = await getProjects(1, MAX_PAGE_SIZE);
  const rows = [...first.data];
  for (let page = 2; rows.length < first.total; page += 1) {
    const next = await getProjects(page, MAX_PAGE_SIZE);
    if (next.data.length === 0) break;
    rows.push(...next.data);
  }
  return { data: rows, total: first.total, page: 1, limit: rows.length };
};

export const updateProject = async (
  projectId: string,
  input: ProjectUpdateInput,
): Promise<ProjectResponse> => {
  const payload = projectUpdateSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.PROJECT.UPDATE(projectId), payload);
  return parseResponse(projectResponseSchema, data, "PATCH /projects/:id");
};

export const checkSlugAvailability = async (
  projectId: string,
  slug: string,
  signal?: AbortSignal,
): Promise<{ available: boolean }> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.SLUG_AVAILABILITY(projectId), {
    params: { slug },
    signal,
  });
  return parseResponse(slugAvailabilitySchema, data, "GET /projects/:id/slug-availability");
};

/** Where a new project goes unless the person names a folder: <folderRoot>/<slug>. */
export const getProjectDefaults = async (): Promise<{ folderRoot: string }> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.DEFAULTS);
  return parseResponse(projectDefaultsSchema, data, "GET /projects/defaults");
};

export const getTrash = async (): Promise<TrashedProject[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROJECT.TRASH);
  return parseResponse(trashResponseSchema, data, "GET /projects/trash");
};

// Hard delete from the trash, history included; there is no way back.
export const purgeProject = async (id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.PROJECT.PURGE(id));
};

export const deleteProject = async (id: string): Promise<DeleteProjectResult> => {
  const { data } = await projectAxios.delete(API_ENDPOINTS.PROJECT.DELETE(id));
  return { purged: data?.purged === true };
};

export const getProjectActivity = async (
  projectId: string,
  filters: ActivityFilters = {},
): Promise<ActivityFeedEntry[]> => {
  const { data } = await historyAxios.get<ActivityFeedEntry[]>(API_ENDPOINTS.HISTORY.FEED, {
    params: { projectId, ...filters },
  });
  return Array.isArray(data) ? data : [];
};

// project-service, not history-service: a deleted project is only undeleted (deletedAt back to null).
export const restoreProjectVersion = async (projectId: string): Promise<ProjectResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.PROJECT.RESTORE(projectId));
  return parseResponse(projectResponseSchema, data, "POST /projects/:id/restore");
};

// The tree allows 100 characters for a name.
const SLUG_LIMIT = 100;

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");

const putSlug = async (projectId: string, slug: string): Promise<void> => {
  await projectAxios.put(API_ENDPOINTS.PROJECT.SLUG(projectId), { slug });
};

// A trashed project keeps its history and takes a random suffix, so the name is free again; false when no suffix was free.
const moveTrashedAside = async (projectId: string, slug: string): Promise<boolean> => {
  let suffix = randomHex(3);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await putSlug(projectId, `${slug.slice(0, SLUG_LIMIT - suffix.length - 1)}-${suffix}`);
      return true;
    } catch (error) {
      if (apiErrorStatus(error) !== 409) throw error;
      suffix += randomHex(2);
    }
  }
  return false;
};

/**
 * A project in the trash holds its name: when the slug is answered 409 and one of them has it, that one moves aside first.
 */
export const changeProjectSlug = async (projectId: string, slug: string): Promise<void> => {
  try {
    await putSlug(projectId, slug);
  } catch (error) {
    if (apiErrorStatus(error) !== 409) throw error;
    const holder = (await getTrash()).find((trashed) => trashed.slug === slug);
    if (!holder || !(await moveTrashedAside(holder.id, slug))) throw error;
    // Taken again meanwhile: this answer stands.
    await putSlug(projectId, slug);
  }
};

export const restoreResourceVersion = async (
  projectId: string,
  kind: "databases",
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.RESOURCES.RESTORE(projectId, kind, id),
    payload,
  );
  return data;
};

export const restoreHistoryVersion = async (
  projectId: string,
  entityType: "EVENT" | "FUNCTION" | "CRON_JOB" | "FLOW" | "CONNECTION" | "ACTOR" | "WORKLOAD" | "COLLECTION" | "EXTERNAL_TOOL" | "ENUM",
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.HISTORY.RESTORE(projectId, entityType, id),
    payload,
  );
  return data;
};

export const restoreTableVersion = async (
  projectId: string,
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.TABLES.RESTORE(projectId, id),
    payload,
  );
  return data;
};
