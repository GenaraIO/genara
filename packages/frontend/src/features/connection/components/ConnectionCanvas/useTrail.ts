"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnectionTrailStore, walk, type LeftView } from "@/store/connectionTrailStore";
import { findScope, type Graph, type Scope } from "@/features/graph/model";

export type Trail = {
  /** The picture this one was opened from, or the one above it; the whole graph has the id "". */
  back?: { id: string; name?: string };
  /** How this picture looked when it was left, on the way back to it. */
  view: LeftView;
  leave: (view: LeftView) => void;
};

const NO_VIEW: LeftView = {};

/** Where one came from in the connections graph, and how it looked there. */
export function useTrail(projectId: string, graph: Graph, open?: Scope): Trail {
  const id = open?.id ?? "";
  const above = useMemo(() => (open ? ["", ...open.above.map((step) => step.id)] : []), [open]);
  const enter = useConnectionTrailStore((state) => state.enter);
  const keep = useConnectionTrailStore((state) => state.leave);
  const trail = useConnectionTrailStore((state) => state.trails[projectId]);
  // As it stood when the picture opened: what is kept from now on is for the next time.
  const [view] = useState(() => {
    const now = walk(trail ?? [], id, above).at(-1);
    return now?.id === id ? now.view : NO_VIEW;
  });

  useEffect(() => enter(projectId, id, above), [enter, projectId, id, above]);
  const leave = useCallback((left: LeftView) => keep(projectId, id, left), [keep, projectId, id]);

  const back = useMemo(() => {
    if (!open) return undefined;
    // What was deleted meanwhile is passed over.
    const before = walk(trail ?? [], id, above).slice(0, -1).findLast((visit) => visit.id === "" || findScope(graph, visit.id));
    const target = before?.id ?? open.above.at(-1)?.id ?? "";
    return { id: target, ...(target === "" ? {} : { name: findScope(graph, target)?.name }) };
  }, [open, trail, id, above, graph]);
  return useMemo(() => ({ back, view, leave }), [back, view, leave]);
}
