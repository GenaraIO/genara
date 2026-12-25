"use client";

import { useCallback, useMemo } from "react";
import { useFlowPalette } from "@/features/flow/hooks";
import { useWorkloads } from "@/features/workload/hooks";
import { useAccessDraftStore } from "@/store/accessDraftStore";
import type { ConnectionResponse, WorkloadResponse } from "@core/schemas/connection";
import { findLoose } from "./graph/loose";
import { applyEdits, type AccessState, type Level } from "./graph/access";
import { buildEdges, buildGraph, buildLinks, type Edge } from "./graph/model";
import { useConnections } from "./hooks";

const NO_CONNECTIONS: ConnectionResponse[] = [];
const NO_WORKLOADS: WorkloadResponse[] = [];
const NO_EDITS: Readonly<Record<string, Level>> = {};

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

/** What is allowed with the unsaved changes on top, and how to change it. */
export function useAccessDraft(projectId: string, data: ConnectionGraph | undefined) {
  const edits = useAccessDraftStore((state) => state.drafts[projectId]) ?? NO_EDITS;
  const setEdits = useAccessDraftStore((state) => state.setEdits);
  const saved = useMemo(() => new Map((data?.edges ?? []).map((edge): [string, Edge] => [edge.key, edge])), [data]);
  const state: AccessState = useMemo(() => {
    // An element deleted meanwhile takes its unsaved changes along.
    const kept = data ? Object.entries(edits).filter(([key]) => key.split(">").every((end) => data.graph.ends.has(end))) : [];
    return { saved, edits: applyEdits({ saved, edits: {} }, Object.fromEntries(kept)) };
  }, [data, saved, edits]);
  const change = useCallback((changes: Record<string, Level>) => setEdits(projectId, applyEdits(state, changes)), [setEdits, projectId, state]);
  const discard = useCallback(() => setEdits(projectId, NO_EDITS), [setEdits, projectId]);
  return { state, change, discard, count: Object.keys(state.edits).length };
}
