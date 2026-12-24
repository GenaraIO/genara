"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type { ExternalToolBody } from "@core/schemas/external-tool";
import { invalidateGraph } from "@/features/connection";
import { createExternalTool, deleteExternalTool, getExternalTools, updateExternalTool } from "./api";

export function useExternalTools(projectId: string | undefined) {
  return useQuery({ queryKey: qk.externalTools(projectId), queryFn: projectId ? () => getExternalTools(projectId) : skipToken });
}

export function useExternalToolMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.externalTools(projectId) });
    // Flow boxes and connections name the tool, and a delete takes its connections with it.
    invalidateGraph(queryClient, projectId);
  };
  const create = useMutation({ mutationFn: (data: ExternalToolBody) => createExternalTool(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: Partial<ExternalToolBody> }) => updateExternalTool(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteExternalTool(projectId, id), onSuccess: invalidate });
  return { create, update, remove };
}
