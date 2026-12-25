import { create } from "zustand";
import type { Layer } from "@/features/connection/graph/map";

/** The way it looked when it was left. */
export type LeftView = { viewport?: { x: number; y: number; zoom: number }; line?: string | null };
/** One picture of the connections graph someone looked at; the whole graph has the id "". */
export type Visit = { id: string; above: string[]; view: LeftView };

interface ConnectionTrailState {
  /** The pictures on the way to the one that is open, per project; it is the last one itself. */
  trails: Readonly<Record<string, readonly Visit[]>>;
  /** The kinds that are switched off, per project: every picture on the way shows the same. */
  hidden: Readonly<Record<string, readonly Layer[]>>;
  enter: (projectId: string, id: string, above: string[]) => void;
  leave: (projectId: string, id: string, view: LeftView) => void;
  setHidden: (projectId: string, layers: Layer[]) => void;
}

const LONGEST = 50;

/** Back where it came from takes the last step off, a step up everything below; any other step is a new one. */
export function walk(trail: readonly Visit[], id: string, above: string[]): readonly Visit[] {
  const last = trail.at(-1);
  if (last?.id === id) return trail;
  if (trail.at(-2)?.id === id) return trail.slice(0, -1);
  const visit: Visit = { id, above, view: {} };
  if (last?.above.includes(id)) {
    const at = trail.findIndex((entry) => entry.id === id);
    return at < 0 ? [visit] : trail.slice(0, at + 1);
  }
  return [...trail, visit].slice(-LONGEST);
}

export const useConnectionTrailStore = create<ConnectionTrailState>()((set) => ({
  trails: {},
  hidden: {},
  enter: (projectId, id, above) => set((state) => ({ trails: { ...state.trails, [projectId]: walk(state.trails[projectId] ?? [], id, above) } })),
  leave: (projectId, id, view) =>
    set((state) => {
      const trail = state.trails[projectId] ?? [];
      const at = trail.findLastIndex((visit) => visit.id === id);
      return at < 0 ? state : { trails: { ...state.trails, [projectId]: trail.map((visit, i) => (i === at ? { ...visit, view: { ...visit.view, ...view } } : visit)) } };
    }),
  setHidden: (projectId, layers) => set((state) => ({ hidden: { ...state.hidden, [projectId]: layers } })),
}));
