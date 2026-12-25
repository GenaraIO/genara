"use client";

import { useEffect, useMemo, type MouseEvent } from "react";
import type { Edge, Link } from "@/features/graph/model";
import { useFlowPickStore } from "@/store/flowPickStore";

const keysOf = (links: readonly Link[]): string[] => [...new Set(links.flatMap((link) => link.edges.map((edge) => edge.key)))];

export type FlowPick = ReturnType<typeof useFlowPick>;

/** The connections chosen for a flow: several lines, also of several pictures, before they go there at once. */
export function useFlowPick(projectId: string, edges: readonly Edge[]) {
  const keys = useFlowPickStore((state) => state.picks[projectId]);
  const { start, toggle, stop } = useFlowPickStore.getState();
  const isOn = keys !== undefined;
  // Escape gives the choice up, as Back does.
  useEffect(() => {
    if (!isOn) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) stop(projectId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOn, projectId, stop]);
  const picked = useMemo(() => new Set(keys), [keys]);
  const chosen = useMemo(() => {
    const byKey = new Map(edges.map((edge) => [edge.key, edge]));
    return (keys ?? []).flatMap((key) => byKey.get(key) ?? []);
  }, [keys, edges]);
  return {
    isOn,
    chosen,
    /** Part of the line is enough: it is marked. */
    has: (links: readonly Link[]) => picked.size > 0 && links.some((link) => link.edges.some((edge) => picked.has(edge.key))),
    /** While choosing every click on a line does, else one with a key held down. */
    isMeant: (event: MouseEvent) => isOn || event.shiftKey || event.metaKey || event.ctrlKey,
    start: (links: readonly Link[] = []) => start(projectId, keysOf(links)),
    toggle: (links: readonly Link[]) => toggle(projectId, keysOf(links)),
    add: (keys: readonly string[]) => start(projectId, keys),
    remove: ({ key }: Edge) => toggle(projectId, [key]),
    stop: () => stop(projectId),
  };
}
