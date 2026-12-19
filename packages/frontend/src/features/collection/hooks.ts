"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type { CollectionBody, CreateCollectionRequest } from "@core/schemas/collection";
import { createCollection, deleteCollection, getCollectionCanDelete, getCollections, replaceCollection } from "./api";

export function useCollections(projectId: string | undefined) {
  return useQuery({ queryKey: qk.collections(projectId), queryFn: projectId ? () => getCollections(projectId) : skipToken });
}

// Enabled only while the delete confirmation is open: the reference scan is not free.
export function useCollectionCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.collectionCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getCollectionCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

// The database list counts collections, so a change makes it stale too.
export function useCollectionMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.collections(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.resources(projectId, "databases") });
    void queryClient.invalidateQueries({ queryKey: qk.collectionCanDeletePrefix(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.databaseCanDeletePrefix(projectId) });
  };
  const create = useMutation({ mutationFn: (data: CreateCollectionRequest) => createCollection(projectId, data), onSuccess: invalidate });
  const replace = useMutation({
    mutationFn: (vars: { id: string; data: CollectionBody }) => replaceCollection(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteCollection(projectId, id), onSuccess: invalidate });
  // Cuts the references of other collections that point at the collection; those collections stay.
  const removeWithContents = useMutation({ mutationFn: (vars: { id: string; plan: string }) => deleteCollection(projectId, vars.id, vars.plan), onSuccess: invalidate, onError: invalidate });
  return { create, replace, remove, removeWithContents };
}
