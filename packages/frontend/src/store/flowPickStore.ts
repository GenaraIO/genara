import { create } from "zustand";

interface FlowPickState {
  /** The connections being chosen for a flow, by project and in the order they were chosen; absent while nobody chooses. */
  picks: Readonly<Record<string, readonly string[]>>;
  start: (projectId: string, keys?: readonly string[]) => void;
  /** Takes them all in, or out again when they are all in. */
  toggle: (projectId: string, keys: readonly string[]) => void;
  stop: (projectId: string) => void;
}

/** Outside the pictures, so what is chosen stays on the way from one service to the next. */
export const useFlowPickStore = create<FlowPickState>()((set) => ({
  picks: {},
  start: (projectId, keys = []) => set((state) => ({ picks: { ...state.picks, [projectId]: [...new Set([...(state.picks[projectId] ?? []), ...keys])] } })),
  toggle: (projectId, keys) =>
    set((state) => {
      const before = state.picks[projectId] ?? [];
      const isIn = keys.every((key) => before.includes(key));
      return { picks: { ...state.picks, [projectId]: isIn ? before.filter((key) => !keys.includes(key)) : [...new Set([...before, ...keys])] } };
    }),
  stop: (projectId) => set((state) => ({ picks: Object.fromEntries(Object.entries(state.picks).filter(([id]) => id !== projectId)) })),
}));

// Back in the browser gives the choice up, any other way through the pictures keeps it. Listened to here, as the
// router has taken the picture away before it could hear of it.
if (typeof window !== "undefined") window.addEventListener("popstate", () => useFlowPickStore.setState({ picks: {} }));
