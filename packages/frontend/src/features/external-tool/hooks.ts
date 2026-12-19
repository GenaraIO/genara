"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type { ExternalToolBody } from "@core/schemas/external-tool";
import { createExternalTool, deleteExternalTool, getExternalTools, grantToolAccess, updateExternalTool, withdrawToolAccess } from "./api";

export function useExternalTools(projectId: string | undefined) {
  return useQuery({ queryKey: qk.externalTools(projectId), queryFn: projectId ? () => getExternalTools(projectId) : skipToken });
}

export function useExternalToolMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.externalTools(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.workflows(projectId) });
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

// Access is drawn into workflows, so a grant or withdrawal makes the workflow list and the access matrix stale too.
export function useToolAccessMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.externalTools(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.workflows(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.accessMatrix(projectId) });
  };
  const grant = useMutation({
    mutationFn: (vars: { id: string; serviceId: string; endpointKey?: string }) => grantToolAccess(projectId, vars.id, vars.serviceId, vars.endpointKey),
    onSuccess: invalidate,
  });
  const withdraw = useMutation({
    mutationFn: (vars: { id: string; serviceId: string; endpointKey?: string }) => withdrawToolAccess(projectId, vars.id, vars.serviceId, vars.endpointKey),
    onSuccess: invalidate,
  });
  return { grant, withdraw };
}
