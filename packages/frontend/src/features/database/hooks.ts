"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type { ResourceBody, ResourceKind } from "@core/schemas/resource";
import { createResource, deleteResource, getResourceCanDelete, getResources, updateResource } from "./api";

export function useResources(projectId: string | undefined, kind: ResourceKind) {
  return useQuery({ queryKey: qk.resources(projectId, kind), queryFn: projectId ? () => getResources(projectId, kind) : skipToken });
}

// Enabled only while the delete confirmation is open: the reference scan is not free.
export function useResourceCanDelete(projectId: string | undefined, kind: ResourceKind, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.databaseCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getResourceCanDelete(projectId, kind, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

// Flow boxes show resource names, so a rename or delete makes them stale too.
export function useResourceMutations(projectId: string, kind: ResourceKind) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.resources(projectId, kind) }),
      // exact: the canvas states share the prefix, and refetching one would reset an open canvas.
      queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.databaseCanDeletePrefix(projectId) }),
    ]);
  const create = useMutation({ mutationFn: (data: ResourceBody) => createResource(projectId, kind, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: ResourceBody }) => updateResource(projectId, kind, vars.id, vars.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteResource(projectId, kind, id), onSuccess: invalidate });
  // Takes the database's tables, collections and connections with it.
  const removeWithContents = useMutation({ mutationFn: (vars: { id: string; plan: string }) => deleteResource(projectId, kind, vars.id, vars.plan), onSuccess: invalidate, onError: invalidate });
  return { create, update, remove, removeWithContents };
}
