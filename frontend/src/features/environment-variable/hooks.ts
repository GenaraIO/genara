"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  createEnvironmentVariable,
  deleteEnvironmentVariable,
  getEnvironmentVariables,
  importEnvironmentVariables,
  restoreEnvironmentVariableVersion,
  updateEnvironmentVariable,
} from "./api";
import type {
  CreateEnvironmentVariableRequest,
  EnvironmentVariable,
  ImportEnvironmentVariablesRequest,
  UpdateEnvironmentVariableRequest,
} from "./types";

export function useEnvironmentVariables(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.environmentVariables(projectId),
    queryFn: projectId ? () => getEnvironmentVariables(projectId) : skipToken,
  });
}

// The detail page addresses a variable by its key (it is the URL segment), not by id.
export function useEnvironmentVariable(projectId: string | undefined, key: string) {
  const query = useEnvironmentVariables(projectId);
  return {
    ...query,
    data: query.data?.find((variable: EnvironmentVariable) => variable.key === key),
  };
}

export function useEnvironmentVariableMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: qk.environmentVariables(projectId) });

  const create = useMutation({
    mutationFn: (data: CreateEnvironmentVariableRequest) =>
      createEnvironmentVariable(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateEnvironmentVariableRequest }) =>
      updateEnvironmentVariable(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteEnvironmentVariable(projectId, id),
    onSuccess: invalidate,
  });

  const importMany = useMutation({
    mutationFn: (data: ImportEnvironmentVariablesRequest) =>
      importEnvironmentVariables(projectId, data),
    onSuccess: invalidate,
  });

  const restore = useMutation({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreEnvironmentVariableVersion(projectId, vars.id, vars.version),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
    },
  });

  return { create, update, remove, importMany, restore };
}
