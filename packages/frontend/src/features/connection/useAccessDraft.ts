"use client";

import { useCallback, useMemo } from "react";
import type { Edge } from "@/features/graph/model";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useAccessDraftStore } from "@/store/accessDraftStore";
import { applyEdits, type AccessState, type Level } from "./graph/access";

const NO_EDITS: Readonly<Record<string, Level>> = {};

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
