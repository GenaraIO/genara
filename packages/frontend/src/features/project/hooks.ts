"use client";

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  createProject,
  duplicateProject,
  importProject,
  deleteProject,
  getTrash,
  getProjectDefaults,
  purgeProject,
  getProject,
  getProjectActivity,
  getAllProjects,
  getProjects,
  PROJECT_PAGE_SIZE,
  getProjectBySlug,
  restoreProjectVersion,
  restoreHistoryVersion,
  restoreResourceVersion,
  restoreTableVersion,
  updateProject,
  changeProjectSlug,
} from "./api";
import type { ActivityEntityType, ActivityFilters } from "./types";
import type { ProjectListFilters } from "./api";
import type { CreateProjectInput, DuplicateProjectInput, ProjectUpdateInput } from "@core/schemas/project";
import { useServiceMutations } from "@/features/service";
import { useDataTypeMutations } from "@/features/data-type";
import { useEndpointMutations } from "@/features/endpoint";
import { useEnvironmentVariableMutations } from "@/features/environment-variable";

// Every project, for pickers and lookups; the overview pages through useProjectPages instead.
export function useProjects(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: qk.projects,
    queryFn: () => getAllProjects(),
    select: (res) => res.data,
    enabled: options?.enabled ?? true,
  });
}

// The overview: one page at a time, name, tag and plugin filters run on the server.
export function useProjectPages(filters: ProjectListFilters, { enabled = true } = {}) {
  return useInfiniteQuery({
    enabled,
    queryKey: qk.projectPages(
      filters.search ?? "",
      filters.tags ?? [],
      filters.pluginIds ?? [],
      filters.sort,
    ),
    queryFn: ({ pageParam }) => getProjects(pageParam, PROJECT_PAGE_SIZE, filters),
    // Keeps the old page while a search narrows it.
    placeholderData: keepPreviousData,
    initialPageParam: 1,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.data.length, 0);
      return last.data.length > 0 && loaded < last.total ? all.length + 1 : undefined;
    },
  });
}

export function useProjectDefaults() {
  return useQuery({ queryKey: qk.projectDefaults, queryFn: getProjectDefaults, staleTime: Infinity });
}

export function useProjectTrash() {
  return useQuery({ queryKey: qk.projectTrash, queryFn: getTrash });
}

export function useProjectBySlug(projectSlug: string) {
  return useQuery({
    queryKey: qk.projectBySlug(projectSlug),
    queryFn: () => getProjectBySlug(projectSlug),
    enabled: Boolean(projectSlug),
  });
}

export function useProject(projectId: string) {
  return useQuery({
    queryKey: qk.project(projectId),
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
  });
}

// Called directly against history-service (feed/versions bypass project-service's proxy).
export function useProjectActivity(projectId: string, filters: ActivityFilters = {}) {
  return useQuery({
    queryKey: qk.projectActivity(projectId, filters),
    queryFn: () => getProjectActivity(projectId, filters),
    enabled: Boolean(projectId),
  });
}

// Routes each feed entry to the restore of its own entity module — no cross-cutting mutation.
export function useVersionRestore(projectId: string) {
  const queryClient = useQueryClient();
  const { restore: restoreService } = useServiceMutations(projectId);
  const { restore: restoreDataType } = useDataTypeMutations(projectId);
  const { restore: restoreEndpoint } = useEndpointMutations(projectId);
  const { restore: restoreVariable } = useEnvironmentVariableMutations(projectId);

  // Undelete only, so id/version go unused; the signature matches the others for byType below.
  const restoreProject = useMutation({
    mutationFn: (_vars: { id: string; version: number }) => restoreProjectVersion(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.project(projectId) });
      queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
    },
  });

  const restoreTable = useMutation({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreTableVersion(projectId, vars.id, vars.version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
      void queryClient.invalidateQueries({ queryKey: qk.tables(projectId) });
    },
  });

  const restoreResource = (kind: "databases") => ({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreResourceVersion(projectId, kind, vars.id, vars.version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
      void queryClient.invalidateQueries({ queryKey: qk.resources(projectId, kind) });
    },
  });
  const restoreDatabase = useMutation(restoreResource("databases"));

  const restoreFromHistory = (
    entityType: "EVENT" | "FUNCTION" | "CRON_JOB" | "FLOW" | "CONNECTION" | "ACTOR" | "WORKLOAD" | "COLLECTION" | "EXTERNAL_TOOL" | "ENUM",
    listKey: readonly unknown[],
    exact = false,
  ) => ({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreHistoryVersion(projectId, entityType, vars.id, vars.version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
      void queryClient.invalidateQueries({ queryKey: listKey, exact });
    },
  });
  const restoreEvent = useMutation(restoreFromHistory("EVENT", qk.events(projectId)));
  const restoreCollection = useMutation(restoreFromHistory("COLLECTION", qk.collections(projectId)));
  const restoreExternalTool = useMutation(restoreFromHistory("EXTERNAL_TOOL", qk.externalTools(projectId)));
  const restoreEnum = useMutation(restoreFromHistory("ENUM", qk.enums(projectId)));
  const restoreFunction = useMutation(restoreFromHistory("FUNCTION", qk.functions(projectId)));
  const restoreCronJob = useMutation(restoreFromHistory("CRON_JOB", qk.cronJobs(projectId)));
  // exact: an open canvas state shares the list's prefix.
  const restoreFlow = useMutation(restoreFromHistory("FLOW", qk.flows(projectId), true));
  const restoreConnection = useMutation(restoreFromHistory("CONNECTION", qk.connections(projectId)));
  const restoreActor = useMutation(restoreFromHistory("ACTOR", qk.actors(projectId)));
  const restoreWorkload = useMutation(restoreFromHistory("WORKLOAD", qk.workloads(projectId)));

  const byType = {
    SERVICE: restoreService,
    DATA_TYPE: restoreDataType,
    ENDPOINT: restoreEndpoint,
    PROJECT: restoreProject,
    ENVIRONMENT_VARIABLE: restoreVariable,
    TABLE: restoreTable,
    COLLECTION: restoreCollection,
    DATABASE: restoreDatabase,
    EXTERNAL_TOOL: restoreExternalTool,
    ENUM: restoreEnum,
    EVENT: restoreEvent,
    FUNCTION: restoreFunction,
    CRON_JOB: restoreCronJob,
    FLOW: restoreFlow,
    CONNECTION: restoreConnection,
    ACTOR: restoreActor,
    WORKLOAD: restoreWorkload,
  } as const;

  type RestoreVars = { entityType: ActivityEntityType; entityId: string; version: number };

  // Relations were retired (project-specification-ts#15) and plugin changes carry no restore: both are shown, never restored.
  const restorerOf = (entityType: ActivityEntityType) => {
    if (entityType === "RELATION" || entityType === "PLUGIN") throw new Error("this entry cannot be restored");
    return byType[entityType];
  };

  const mutate = (vars: RestoreVars) =>
    restorerOf(vars.entityType).mutate({ id: vars.entityId, version: vars.version });

  const mutateAsync = async (vars: RestoreVars) => {
    await restorerOf(vars.entityType).mutateAsync({ id: vars.entityId, version: vars.version });
  };

  return {
    mutate,
    mutateAsync,
    isPending:
      restoreService.isPending ||
      restoreDataType.isPending ||
      restoreEndpoint.isPending ||
      restoreProject.isPending ||
      restoreVariable.isPending ||
      restoreEvent.isPending ||
      restoreFunction.isPending ||
      restoreFlow.isPending ||
      restoreConnection.isPending ||
      restoreActor.isPending ||
      restoreWorkload.isPending,
    isError:
      restoreService.isError ||
      restoreDataType.isError ||
      restoreEndpoint.isError ||
      restoreProject.isError ||
      restoreVariable.isError ||
      restoreEvent.isError ||
      restoreFunction.isError ||
      restoreFlow.isError ||
      restoreConnection.isError ||
      restoreActor.isError ||
      restoreWorkload.isError,
    // Exactly one of them ever runs per mutate() call, so at most one carries an error.
    error:
      restoreService.error ??
      restoreDataType.error ??
      restoreEndpoint.error ??
      restoreProject.error ??
      restoreVariable.error ??
      restoreEvent.error ??
      restoreFunction.error ??
      restoreFlow.error ??
      restoreConnection.error ??
      restoreActor.error ??
      restoreWorkload.error,
  };
}

// Undoing a creation from the history: removes the entity through its own delete route.
export function useEntityRemove(projectId: string) {
  const queryClient = useQueryClient();
  const { remove: removeService } = useServiceMutations(projectId);
  const { remove: removeDataType } = useDataTypeMutations(projectId);
  const { remove: removeEndpoint } = useEndpointMutations(projectId);
  const { remove: removeVariable } = useEnvironmentVariableMutations(projectId);

  const mutateAsync = async (vars: {
    entityType: ActivityEntityType;
    entityId: string;
    serviceId?: string;
  }) => {
    const { entityType, entityId, serviceId } = vars;
    if (entityType === "SERVICE") await removeService.mutateAsync(entityId);
    else if (entityType === "DATA_TYPE") await removeDataType.mutateAsync(entityId);
    else if (entityType === "ENVIRONMENT_VARIABLE") await removeVariable.mutateAsync(entityId);
    else if (entityType === "ENDPOINT" && serviceId)
      await removeEndpoint.mutateAsync({ serviceId, id: entityId });
    else throw new Error(`Cannot remove ${entityType} from the history`);
    await queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
  };

  return {
    mutateAsync,
    isPending:
      removeService.isPending ||
      removeDataType.isPending ||
      removeEndpoint.isPending ||
      removeVariable.isPending,
  };
}

export function useProjectMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.projectTrash });
    return queryClient.invalidateQueries({ queryKey: qk.projects });
  };

  const create = useMutation({
    mutationFn: (data: CreateProjectInput) => createProject(data),
    onSuccess: invalidate,
  });

  const duplicate = useMutation({
    mutationFn: ({ projectId, data }: { projectId: string; data: DuplicateProjectInput }) =>
      duplicateProject(projectId, data),
    onSuccess: invalidate,
  });

  const importFromPlan = useMutation({
    mutationFn: (payload: unknown) => importProject(payload),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteProject(id),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ projectId, data }: { projectId: string; data: ProjectUpdateInput }) =>
      updateProject(projectId, data),
    onSuccess: invalidate,
  });

  const changeSlug = useMutation({
    mutationFn: ({ projectId, slug }: { projectId: string; slug: string }) => changeProjectSlug(projectId, slug),
    onSuccess: invalidate,
  });

  const restore = useMutation({
    mutationFn: (id: string) => restoreProjectVersion(id),
    onSuccess: invalidate,
  });

  const purge = useMutation({
    mutationFn: (id: string) => purgeProject(id),
    onSuccess: invalidate,
  });

  return { create, duplicate, importFromPlan, remove, update, changeSlug, restore, purge };
}
