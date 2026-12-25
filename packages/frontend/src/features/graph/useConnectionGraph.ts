"use client";

import { useMemo } from "react";
import { useWorkloads } from "@/features/workload/hooks";
import type { ConnectionResponse, WorkloadResponse } from "@core/schemas/connection";
import { findLoose } from "./loose";
import { buildEdges, buildGraph, buildLinks } from "./model";
import { useConnections, useFlowPalette } from "./hooks";

const NO_CONNECTIONS: ConnectionResponse[] = [];
const NO_WORKLOADS: WorkloadResponse[] = [];

/** The project as the connection pages show it: elements by service and workload, and who talks to whom. */
export function useConnectionGraph(projectId: string) {
  const palette = useFlowPalette(projectId);
  const workloads = useWorkloads(projectId);
  const connections = useConnections(projectId);
  const list = connections.data ?? NO_CONNECTIONS;
  const groups = workloads.data ?? NO_WORKLOADS;
  const data = useMemo(() => {
    if (!palette.data || !workloads.data || !connections.data) return undefined;
    const graph = buildGraph(palette.data, groups, list);
    const edges = buildEdges(graph, list);
    return { graph, edges, links: buildLinks(graph, edges), loose: findLoose(graph, edges) };
  }, [palette.data, workloads.data, connections.data, groups, list]);
  return { data, isError: palette.isError || workloads.isError || connections.isError };
}

export type ConnectionGraph = NonNullable<ReturnType<typeof useConnectionGraph>["data"]>;
