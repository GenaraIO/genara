"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  createDataType,
  deleteDataType,
  getDataTypeCanDelete,
  getDataTypes,
  getDataTypeReferences,
  getDataTypeVersions,
  restoreDataTypeVersion,
  updateDataType,
} from "./api";
import type { CreateDataTypeRequest, UpdateDataTypeRequest } from "@core/schemas/data-type";

export function useDataTypes(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.dataTypes(projectId),
    queryFn: projectId ? () => getDataTypes(projectId) : skipToken,
  });
}

export function useDataTypeReferences(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.dataTypeReferences(projectId),
    queryFn: projectId ? () => getDataTypeReferences(projectId) : skipToken,
  });
}

// Enabled only while the delete confirmation is open: the reference scan is not free.
export function useDataTypeCanDelete(
  projectId: string | undefined,
  id: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.dataTypeCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getDataTypeCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

// history-service's .strict() schema requires the real project id as query param.
export function useDataTypeVersions(projectId: string, dataTypeId: string) {
  return useQuery({
    queryKey: qk.dataTypeVersions(projectId, dataTypeId),
    queryFn: () => getDataTypeVersions(projectId, dataTypeId),
    enabled: Boolean(projectId && dataTypeId),
  });
}

export function useDataTypeMutations(projectId: string) {
  const queryClient = useQueryClient();
  // A saved field can join or leave a rule set, so the sets' "used by" lists go stale too.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.dataTypes(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.ruleSets(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.dataTypeCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.ruleSetCanDeletePrefix(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (data: CreateDataTypeRequest) => createDataType(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateDataTypeRequest }) =>
      updateDataType(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteDataType(projectId, id),
    onSuccess: invalidate,
  });
  // Cuts every reference to the type; fields of other types, endpoint uses and the events with this payload go or lose it.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteDataType(projectId, vars.id, vars.plan),
    onSuccess: invalidate,
    // A refused plan means the references changed: the dialog reloads the list the user has to see again.
    onError: (_error, vars) => queryClient.invalidateQueries({ queryKey: qk.dataTypeCanDelete(projectId, vars.id) }),
  });

  const restore = useMutation({
    mutationFn: (vars: { id: string; version: number }) =>
      restoreDataTypeVersion(projectId, vars.id, vars.version),
    onSuccess: (_result, vars) => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: qk.dataTypeVersions(projectId, vars.id) });
      queryClient.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
    },
  });

  return { create, update, remove, removeWithContents, restore };
}
