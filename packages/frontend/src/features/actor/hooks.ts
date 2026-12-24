"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { invalidateGraph } from "@/features/connection/hooks";
import type { CreateActorRequest, UpdateActorRequest } from "@core/schemas/connection";
import { createActor, deleteActor, getActorCanDelete, getActors, updateActor } from "./api";

export function useActors(projectId: string | undefined) {
  return useQuery({ queryKey: qk.actors(projectId), queryFn: projectId ? () => getActors(projectId) : skipToken });
}

export function useActorCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.actorCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getActorCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useActorMutations(projectId: string) {
  const queryClient = useQueryClient();
  // An actor's name shows on its connections and on flow boxes.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.actors(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
      invalidateGraph(queryClient, projectId),
    ]);
  const create = useMutation({ mutationFn: (data: CreateActorRequest) => createActor(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateActorRequest }) => updateActor(projectId, vars.id, vars.data),
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (vars: { id: string; plan?: string }) => deleteActor(projectId, vars.id, vars.plan), onSettled: invalidate });
  return { create, update, remove };
}
