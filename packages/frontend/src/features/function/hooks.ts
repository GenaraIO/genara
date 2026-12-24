"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { invalidateGraph } from "@/features/connection/hooks";
import {
  createCronJob,
  createFunction,
  deleteCronJob,
  deleteFunction,
  getCronJobCanDelete,
  getCronJobs,
  getFunctionCanDelete,
  getFunctions,
  updateCronJob,
  updateFunction,
} from "./api";
import type { CreateFunctionRequest, UpdateFunctionRequest } from "@core/schemas/function";
import type { CreateCronJobRequest, UpdateCronJobRequest } from "@core/schemas/cron-job";

export function useProjectFunctions(projectId: string | undefined) {
  return useQuery({ queryKey: qk.functions(projectId), queryFn: projectId ? () => getFunctions(projectId) : skipToken });
}

export function useServiceFunctions(projectId: string | undefined, serviceId: string) {
  return useQuery({
    queryKey: qk.serviceFunctions(projectId, serviceId),
    queryFn: projectId && serviceId ? () => getFunctions(projectId, serviceId) : skipToken,
  });
}

export function useFunctionCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.functionCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getFunctionCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useFunctionMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.functions(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.functionCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
    ]);

  const create = useMutation({ mutationFn: (data: CreateFunctionRequest) => createFunction(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateFunctionRequest }) => updateFunction(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteFunction(projectId, id), onSuccess: invalidate });
  // Takes the function's connections, and the flow edges drawing them, along.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteFunction(projectId, vars.id, vars.plan),
    onSettled: async () => {
      await invalidate();
      await invalidateGraph(queryClient, projectId);
    },
  });

  return { create, update, remove, removeWithContents };
}

export function useCronJobs(projectId: string | undefined) {
  return useQuery({ queryKey: qk.cronJobs(projectId), queryFn: projectId ? () => getCronJobs(projectId) : skipToken });
}

export function useCronJobCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.cronJobCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getCronJobCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useCronJobMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: qk.cronJobs(projectId) });
    await queryClient.invalidateQueries({ queryKey: qk.cronJobCanDeletePrefix(projectId) });
    await queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) });
  };

  const create = useMutation({ mutationFn: (data: CreateCronJobRequest) => createCronJob(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateCronJobRequest }) => updateCronJob(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteCronJob(projectId, id), onSuccess: invalidate });
  // Takes the job's connections, and the flow edges drawing them, along.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteCronJob(projectId, vars.id, vars.plan),
    onSettled: async () => {
      await invalidate();
      await invalidateGraph(queryClient, projectId);
    },
  });

  return { create, update, remove, removeWithContents };
}
