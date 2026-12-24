"use client";

import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type { BulkConnectionRequest, CreateConnectionRequest } from "@core/schemas/connection";
import {
  createConnection,
  deleteConnection,
  getConnectionCanDelete,
  getConnections,
  getServiceDependencies,
  grantAll,
  revokeAll,
  type ConnectionFilter,
} from "./api";

export function useConnections(projectId: string | undefined, filter: ConnectionFilter = {}, enabled = true) {
  return useQuery({
    queryKey: qk.connectionList(projectId, filter),
    queryFn: projectId ? () => getConnections(projectId, filter) : skipToken,
    enabled,
  });
}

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

/**
 * What a change to the graph makes stale: every connection list, the derived service dependencies, the flows (a flow
 * shows edges) and the access the database, tool and service views read from it.
 */
export async function invalidateGraph(queryClient: QueryClient, projectId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: qk.connections(projectId) }),
    queryClient.invalidateQueries({ queryKey: qk.serviceDependencies(projectId) }),
    // exact: the canvas states share the prefix, and refetching one would reset an open canvas.
    queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true }),
    queryClient.invalidateQueries({ queryKey: qk.resources(projectId, "databases") }),
    queryClient.invalidateQueries({ queryKey: qk.externalTools(projectId) }),
  ]);
}

export function useConnectionMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => invalidateGraph(queryClient, projectId);

  const create = useMutation({ mutationFn: (data: CreateConnectionRequest) => createConnection(projectId, data), onSuccess: invalidate });
  const remove = useMutation({
    mutationFn: (vars: { id: string; plan?: string }) => deleteConnection(projectId, vars.id, vars.plan),
    onSettled: invalidate,
  });
  const grant = useMutation({ mutationFn: (data: BulkConnectionRequest) => grantAll(projectId, data), onSuccess: invalidate });
  const revoke = useMutation({
    mutationFn: (vars: { data: Pick<BulkConnectionRequest, "from" | "serviceId">; plan?: string }) => revokeAll(projectId, vars.data, vars.plan),
    onSettled: invalidate,
  });

  return { create, remove, grant, revoke };
}
