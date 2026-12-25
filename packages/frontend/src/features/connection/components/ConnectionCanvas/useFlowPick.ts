"use client";

import { useMemo, type MouseEvent } from "react";
import type { Edge, Link } from "@/features/graph/model";
import { useFlowPickStore } from "@/store/flowPickStore";

const keysOf = (links: readonly Link[]): string[] => [...new Set(links.flatMap((link) => link.edges.map((edge) => edge.key)))];

export type FlowPick = ReturnType<typeof useFlowPick>;

/** The connections chosen for a flow: several lines, also of several pictures, before they go there at once. */
export function useFlowPick(projectId: string, edges: readonly Edge[]) {
  const keys = useFlowPickStore((state) => state.picks[projectId]);
  const { start, toggle, stop } = useFlowPickStore.getState();
  const picked = useMemo(() => new Set(keys), [keys]);
  const chosen = useMemo(() => {
    const byKey = new Map(edges.map((edge) => [edge.key, edge]));
    return (keys ?? []).flatMap((key) => byKey.get(key) ?? []);
  }, [keys, edges]);
  return {
    isOn: keys !== undefined,
    chosen,
    /** Part of the line is enough: it is marked. */
    has: (links: readonly Link[]) => picked.size > 0 && links.some((link) => link.edges.some((edge) => picked.has(edge.key))),
    /** While choosing every click on a line does, else one with a key held down. */
    isMeant: (event: MouseEvent) => keys !== undefined || event.shiftKey || event.metaKey || event.ctrlKey,
    start: (links: readonly Link[] = []) => start(projectId, keysOf(links)),
    toggle: (links: readonly Link[]) => toggle(projectId, keysOf(links)),
    add: (keys: readonly string[]) => start(projectId, keys),
    remove: ({ key }: Edge) => toggle(projectId, [key]),
    stop: () => stop(projectId),
  };
}
