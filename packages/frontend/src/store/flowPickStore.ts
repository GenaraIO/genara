import { create } from "zustand";

/** What is chosen, in the order it was: connections by their key, cards by the id of what they stand for. */
export type Picks = { readonly edges: readonly string[]; readonly nodes: readonly string[] };

const NOTHING: Picks = { edges: [], nodes: [] };

interface FlowPickState {
  /** By project; absent while nobody chooses. */
  picks: Readonly<Record<string, Picks>>;
  start: (projectId: string, more?: Partial<Picks>) => void;
  /** Takes them all in, or out again when they are all in. */
  toggle: (projectId: string, some: Partial<Picks>) => void;
  stop: (projectId: string) => void;
}

const union = (a: readonly string[], b: readonly string[] = []) => [...new Set([...a, ...b])];
const without = (a: readonly string[], b: readonly string[] = []) => a.filter((key) => !b.includes(key));
const join = (a: Picks, b: Partial<Picks>, how: typeof union): Picks => ({ edges: how(a.edges, b.edges), nodes: how(a.nodes, b.nodes) });
const holds = (a: Picks, b: Partial<Picks>) => (b.edges ?? []).every((key) => a.edges.includes(key)) && (b.nodes ?? []).every((id) => a.nodes.includes(id));

/** Outside the pictures, so what is chosen stays on the way from one service to the next. */
export const useFlowPickStore = create<FlowPickState>()((set) => ({
  picks: {},
  start: (projectId, more = {}) => set((state) => ({ picks: { ...state.picks, [projectId]: join(state.picks[projectId] ?? NOTHING, more, union) } })),
  toggle: (projectId, some) =>
    set((state) => {
      const before = state.picks[projectId] ?? NOTHING;
      return { picks: { ...state.picks, [projectId]: join(before, some, holds(before, some) ? without : union) } };
    }),
  stop: (projectId) => set((state) => ({ picks: Object.fromEntries(Object.entries(state.picks).filter(([id]) => id !== projectId)) })),
}));

// Back in the browser gives the choice up, any other way through the pictures keeps it. Listened to here, as the
// router has taken the picture away before it could hear of it.
if (typeof window !== "undefined") window.addEventListener("popstate", () => useFlowPickStore.setState({ picks: {} }));
