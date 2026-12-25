"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { refreshElements } from "@/api/refreshElements";
import type { CreateConnectionRequest, SetManyConnectionsRequest } from "@core/schemas/connection";
import {
  createConnection,
  deleteConnection,
  getConnectionCanDelete,
  getServiceDependencies,
  setManyConnections,
} from "./api";

export function useConnectionCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.connectionCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getConnectionCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useServiceDependencies(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.serviceDependencies(projectId),
    queryFn: projectId ? () => getServiceDependencies(projectId) : skipToken,
  });
}

export function useConnectionMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => refreshElements(queryClient, projectId);

  const create = useMutation({ mutationFn: (data: CreateConnectionRequest) => createConnection(projectId, data), onSuccess: invalidate });
  const remove = useMutation({
    mutationFn: (vars: { id: string; plan?: string }) => deleteConnection(projectId, vars.id, vars.plan),
    onSettled: invalidate,
  });
  const setMany = useMutation({
    mutationFn: (vars: { data: SetManyConnectionsRequest; plan?: string }) => setManyConnections(projectId, vars.data, vars.plan),
    // Awaited: the unsaved marks go when the lists show what was saved.
    onSuccess: invalidate,
  });

  return { create, remove, setMany };
}
