"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { getConnections, getFlowPalette, type ConnectionFilter } from "./api";

export function useConnections(projectId: string | undefined, filter: ConnectionFilter = {}, enabled = true) {
  return useQuery({
    queryKey: qk.connectionList(projectId, filter),
    queryFn: projectId ? () => getConnections(projectId, filter) : skipToken,
    enabled,
  });
}

export function useFlowPalette(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.flowPalette(projectId),
    queryFn: projectId ? () => getFlowPalette(projectId) : skipToken,
  });
}
