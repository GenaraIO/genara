"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  createCronJob,
  createProcess,
  deleteCronJob,
  deleteProcess,
  getCronJobCanDelete,
  getCronJobs,
  getProcessCanDelete,
  getProcesses,
  getProjectProcesses,
  updateCronJob,
  updateProcess,
} from "./api";
import { ownerKey, type ProcessOwner } from "./types";
import type { CreateCronJobRequest, CreateProcessRequest, UpdateCronJobRequest, UpdateProcessRequest } from "@core/schemas/process";

export function useProjectProcesses(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.projectProcesses(projectId),
    queryFn: projectId ? () => getProjectProcesses(projectId) : skipToken,
  });
}

export function useServiceProcesses(projectId: string | undefined, serviceId: string) {
  return useQuery({
    queryKey: qk.processes(projectId, serviceId),
    queryFn: projectId && serviceId ? () => getProcesses(projectId, { serviceId }) : skipToken,
  });
}

export function useProcessCanDelete(
  projectId: string | undefined,
  owner: ProcessOwner | undefined,
  id: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.processCanDelete(projectId, owner ? ownerKey(owner) : "", id ?? ""),
    queryFn: projectId && owner && id ? () => getProcessCanDelete(projectId, owner, id) : skipToken,
    enabled: enabled && Boolean(projectId && owner && id),
  });
}

/** Writes under one owner; the owner is resolved per call, so one hook serves a picker that changes. */
export function useProcessMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.projectProcesses(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.processCanDeletePrefix(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (vars: { owner: ProcessOwner; data: CreateProcessRequest }) => createProcess(projectId, vars.owner, vars.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: (vars: { owner: ProcessOwner; id: string; data: UpdateProcessRequest }) =>
      updateProcess(projectId, vars.owner, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (vars: { owner: ProcessOwner; id: string }) => deleteProcess(projectId, vars.owner, vars.id),
    onSuccess: invalidate,
  });
  // Takes the workflow elements and arrows that draw the process out of all workflows first.
  const removeWithContents = useMutation({
    mutationFn: (vars: { owner: ProcessOwner; id: string; plan: string }) => deleteProcess(projectId, vars.owner, vars.id, vars.plan),
    onSuccess: invalidate,
    onError: invalidate,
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
    await queryClient.invalidateQueries({ queryKey: qk.projectProcesses(projectId) });
    await queryClient.invalidateQueries({ queryKey: qk.cronJobCanDeletePrefix(projectId) });
  };

  const create = useMutation({ mutationFn: (data: CreateCronJobRequest) => createCronJob(projectId, data), onSuccess: invalidate });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateCronJobRequest }) => updateCronJob(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteCronJob(projectId, id), onSuccess: invalidate });
  // Takes the workflow elements and arrows that draw the job out of all workflows first.
  const removeWithContents = useMutation({ mutationFn: (vars: { id: string; plan: string }) => deleteCronJob(projectId, vars.id, vars.plan), onSuccess: invalidate, onError: invalidate });

  return { create, update, remove, removeWithContents };
}
