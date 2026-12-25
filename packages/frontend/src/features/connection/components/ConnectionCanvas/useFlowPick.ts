"use client";

import { useEffect, useMemo, type MouseEvent } from "react";
import { findScope, type Edge, type End, type Graph, type Link } from "@/features/graph/model";
import { endsOfNode } from "@/features/graph/partners";
import { useFlowPickStore, type Picks } from "@/store/flowPickStore";
import type { Place, Standing } from "../Connect/useConnect";

const NOTHING: Picks = { edges: [], nodes: [] };
const keysOf = (links: readonly Link[]): string[] => [...new Set(links.flatMap((link) => link.edges.map((edge) => edge.key)))];

export type PickedNode = { id: string; name: string; ends: readonly End[]; /** It is that one element, not a group. */ element?: End };
export type FlowPick = ReturnType<typeof useFlowPick>;

/** The lines and cards chosen for a flow, also of several pictures, before they go there at once. */
export function useFlowPick(projectId: string, { graph, edges }: { graph: Graph; edges: readonly Edge[] }) {
  const picks = useFlowPickStore((state) => state.picks[projectId]);
  const { start, toggle, stop } = useFlowPickStore.getState();
  const isOn = picks !== undefined;
  // Escape gives the choice up, as Back does.
  useEffect(() => {
    if (!isOn) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) stop(projectId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOn, projectId, stop]);

  const found = useMemo(() => {
    const { edges: keys, nodes: ids } = picks ?? NOTHING;
    const byKey = new Map(edges.map((edge) => [edge.key, edge]));
    const lines = keys.flatMap((key) => byKey.get(key) ?? []);
    const nodes = ids.flatMap((id): PickedNode[] => {
      const scope = findScope(graph, id);
      return scope ? [{ id, name: scope.name, ends: endsOfNode(graph, id), ...(scope.kind === "element" ? { element: scope.element } : {}) }] : [];
    });
    // Two groups may hold the same element: a workload and a service of it.
    const ends = [...new Map(nodes.flatMap((node) => node.ends).map((end) => [end.key, end])).values()];
    const inside = new Set(ends.map((end) => end.key));
    return { lines, nodes, ends, between: edges.filter((edge) => inside.has(edge.from.key) && inside.has(edge.to.key) && !keys.includes(edge.key)), picked: new Set(keys), pickedNodes: new Set(ids) };
  }, [picks, graph, edges]);
  const { lines, nodes, ends, between, picked, pickedNodes } = found;

  return {
    isOn,
    lines,
    nodes,
    ends,
    /** The connections among the chosen cards: they come along. */
    between,
    /** Part of the line is enough: it is marked. */
    has: (links: readonly Link[]) => picked.size > 0 && links.some((link) => link.edges.some((edge) => picked.has(edge.key))),
    pickedNodes,
    /** While choosing every click on a line does, else one with a key held down. */
    isMeant: (event: MouseEvent) => isOn || event.shiftKey || event.metaKey || event.ctrlKey,
    start: (links: readonly Link[] = []) => start(projectId, { edges: keysOf(links) }),
    toggle: (links: readonly Link[]) => toggle(projectId, { edges: keysOf(links) }),
    toggleNode: (id: string) => toggle(projectId, { nodes: [id] }),
    add: (keys: readonly string[]) => start(projectId, { edges: keys }),
    remove: ({ key }: Edge) => toggle(projectId, { edges: [key] }),
    stop: () => stop(projectId),
    /** A line to or from a chosen card is one to or from all of them, but not from one of them to another. */
    standing: (idOf: (place: Place) => string | undefined, own: Standing | undefined, place: Place, other: Place | undefined, label: string): Standing | undefined => {
      const isPicked = (at: Place | undefined) => at !== undefined && pickedNodes.has(idOf(at) ?? "");
      if (nodes.length < 2 || !isPicked(place) || isPicked(other)) return own;
      return { ends, name: label, isChosen: nodes.every((node) => node.element) };
    },
  };
}
