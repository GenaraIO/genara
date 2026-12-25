"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { invalidateGraph } from "@/features/connection/hooks";
import {
  createService,
  deleteService,
  duplicateService,
  getService,
  getServiceCanDelete,
  getServices,
  getServiceVersions,
  restoreServiceVersion,
  updateService,
} from "./api";
import type { CreateServiceRequest, UpdateServiceRequest } from "./types";

// Optional id: unresolved on first render, and "" would build `//services` (see assertResolvedPath).
export function useServices(projectId: string | undefined, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: qk.services(projectId),
    queryFn: projectId ? () => getServices(projectId) : skipToken,
    enabled: options?.enabled ?? true,
  });
}

//TODO: for better ux maybe add Optimistic Updates
export function useService(projectId: string | undefined, serviceId: string) {
  return useQuery({
    queryKey: qk.service(projectId, serviceId),
    queryFn: projectId && serviceId ? () => getService(projectId, serviceId) : skipToken,
  });
}

// Only enabled while the delete confirmation is actually open (see the services list page).
export function useServiceCanDelete(
  projectId: string | undefined,
  id: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.serviceCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getServiceCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

// history-service's .strict() schema requires the real project id as query param.
export function useServiceVersions(projectId: string, serviceId: string) {
  return useQuery({
    queryKey: qk.serviceVersions(projectId, serviceId),
    queryFn: () => getServiceVersions(projectId, serviceId),
    enabled: Boolean(projectId && serviceId),
  });
}

export function useServiceMutations(projectId: string) {
  const queryClient = useQueryClient();
  // Invalidating the list prefix also covers the per-service detail queries.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.services(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.serviceCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (data: CreateServiceRequest) => createService(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateServiceRequest }) =>
      updateService(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteService(projectId, id),
    onSuccess: invalidate,
  });

  // The service goes with its endpoints, functions and connections and leaves the flows, so those lists refresh too.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteService(projectId, vars.id, vars.plan),
    onError: () => queryClient.invalidateQueries({ queryKey: qk.serviceCanDeletePrefix(projectId) }),
    onSuccess: () => {
      invalidate();
      invalidateGraph(queryClient, projectId);
      queryClient.invalidateQueries({ queryKey: qk.endpointsPrefix(projectId) });
      queryClient.invalidateQueries({ queryKey: qk.functions(projectId) });
      queryClient.invalidateQueries({ queryKey: qk.workloads(projectId) });
    },
  });

  // A copy brings endpoints, functions and variable links along, so those lists refresh too.
  const duplicate = useMutation({
    mutationFn: (id: string) => duplicateService(projectId, id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: qk.endpointsPrefix(projectId) });
      queryClient.invalidateQueries({ queryKey: qk.functions(projectId) });
      queryClient.invalidateQueries({ queryKey: qk.environmentVariables(projectId) });
      invalidateGraph(queryClient, projectId);
    },
  });

  // A restore rewrites the live service and appends a version, so the feed refreshes too.
  const restore = useMutation({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreServiceVersion(projectId, vars.id, vars.version),
    onSuccess: (_result, vars) => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: qk.serviceVersions(projectId, vars.id) });
      queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
    },
  });

  return { create, update, remove, removeWithContents, duplicate, restore };
}
