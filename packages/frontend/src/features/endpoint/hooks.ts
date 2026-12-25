"use client";

import {
  skipToken,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  createEndpoint,
  deleteEndpoint,
  getEndpointCanDelete,
  getEndpointLineage,
  getEndpoints,
  getEndpointVersions,
  restoreEndpointVersion,
  updateEndpoint,
} from "./api";
import type { CreateEndpointRequest, EndpointResponse, UpdateEndpointRequest } from "./types";

export function useServiceEndpoints(projectId: string | undefined, serviceId: string) {
  return useQuery({
    queryKey: qk.endpoints(projectId, serviceId),
    queryFn: projectId && serviceId ? () => getEndpoints(projectId, serviceId) : skipToken,
  });
}

// One query per service so parallel loads don't fight over a shared loading flag.
export function useProjectEndpoints(projectId: string | undefined, serviceIds: string[]) {
  return useQueries({
    queries: serviceIds.map((serviceId) => ({
      queryKey: qk.endpoints(projectId, serviceId),
      queryFn: projectId ? () => getEndpoints(projectId, serviceId) : skipToken,
    })),
    combine: (results) => ({
      endpointsByService: Object.fromEntries(
        serviceIds.map((serviceId, i) => [serviceId, results[i]?.data ?? []]),
      ) as Record<string, EndpointResponse[]>,
      isLoading: results.some((r) => r.isLoading),
      isError: results.some((r) => r.isError),
    }),
  });
}

// Only enabled while the delete confirmation is actually open (see EndpointModal).
export function useEndpointCanDelete(
  projectId: string | undefined,
  serviceId: string | undefined,
  id: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.endpointCanDelete(projectId, serviceId ?? "", id ?? ""),
    queryFn:
      projectId && serviceId && id
        ? () => getEndpointCanDelete(projectId, serviceId, id)
        : skipToken,
    enabled: enabled && Boolean(projectId && serviceId && id),
  });
}

// Only meaningful once the endpoint exists — new, unsaved endpoints can't be in a flow yet.
export function useEndpointLineage(
  projectId: string | undefined,
  serviceId: string | undefined,
  id: string | undefined,
) {
  return useQuery({
    queryKey: qk.endpointLineage(projectId, serviceId ?? "", id ?? ""),
    queryFn:
      projectId && serviceId && id ? () => getEndpointLineage(projectId, serviceId, id) : skipToken,
    enabled: Boolean(projectId && serviceId && id),
  });
}

// history-service's .strict() schema requires the real project id as query param.
export function useEndpointVersions(projectId: string, endpointId: string) {
  return useQuery({
    queryKey: qk.endpointVersions(projectId, endpointId),
    queryFn: () => getEndpointVersions(projectId, endpointId),
    enabled: Boolean(projectId && endpointId),
  });
}

export function useEndpointMutations(projectId: string) {
  const queryClient = useQueryClient();
  // The reference map aggregates endpoint references across services, so it goes too.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.endpointsPrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.dataTypeReferences(projectId) }),
      // A saved response change must not leave an old delete check behind.
      queryClient.invalidateQueries({ queryKey: qk.endpointCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (vars: { serviceId: string; data: CreateEndpointRequest }) =>
      createEndpoint(projectId, vars.serviceId, vars.data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { serviceId: string; id: string; data: UpdateEndpointRequest }) =>
      updateEndpoint(projectId, vars.serviceId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (vars: { serviceId: string; id: string }) =>
      deleteEndpoint(projectId, vars.serviceId, vars.id),
    onSuccess: invalidate,
  });
  // Takes the boxes and connections of the endpoint out of every flow first.
  const removeWithContents = useMutation({
    mutationFn: (vars: { serviceId: string; id: string; plan: string }) =>
      deleteEndpoint(projectId, vars.serviceId, vars.id, vars.plan),
    onSuccess: invalidate,
    onError: invalidate,
  });

  // A restore rewrites the live endpoint and appends a version, so the feed refreshes too.
  const restore = useMutation({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreEndpointVersion(projectId, vars.id, vars.version),
    onSuccess: (_result, vars) => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: qk.endpointVersions(projectId, vars.id) });
      queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
    },
  });

  return { create, update, remove, removeWithContents, restore };
}
