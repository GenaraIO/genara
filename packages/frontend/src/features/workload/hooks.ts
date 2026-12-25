"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { refreshElements } from "@/api/refreshElements";
import type { CreateWorkloadRequest, UpdateWorkloadRequest } from "@core/schemas/connection";
import { createWorkload, deleteWorkload, getWorkloads, updateWorkload } from "./api";

export function useWorkloads(projectId: string | undefined) {
  return useQuery({ queryKey: qk.workloads(projectId), queryFn: projectId ? () => getWorkloads(projectId) : skipToken });
}

export function useWorkloadMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => refreshElements(queryClient, projectId);
  const create = useMutation({ mutationFn: (data: CreateWorkloadRequest) => createWorkload(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateWorkloadRequest }) => updateWorkload(projectId, vars.id, vars.data),
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteWorkload(projectId, id), onSuccess: invalidate });
  return { create, update, remove };
}
