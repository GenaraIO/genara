import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { FlowCanvasBody } from "@/features/flow/doc";
import type { FlowSeed } from "@/features/flow/seed";

/** A flow somebody is drawing and has not saved. It lives in this browser only. */
export type FlowDraft = {
  id: string;
  projectId: string;
  /** Absent while nobody has named it: the suggested name follows what it shows. */
  name?: string;
  description: string;
  /** The service or workload it was started from. */
  about?: string;
  canvas: FlowCanvasBody;
  /** The flow is there already, only its canvas could not be saved: trying again must not ask for a second one. */
  flowId?: string;
};

interface FlowDraftState {
  drafts: Readonly<Record<string, FlowDraft>>;
  /** What was sent to a saved flow from elsewhere and is not saved there yet, by flow id. */
  seeds: Readonly<Record<string, FlowSeed>>;
  /** Starting one takes away those that were left empty. */
  start: (draft: FlowDraft) => void;
  change: (id: string, change: Partial<Omit<FlowDraft, "id" | "projectId">>) => void;
  drop: (id: string) => void;
  sow: (flowId: string, seed: FlowSeed | undefined) => void;
}

export const isEmptyDraft = ({ name, description, canvas }: FlowDraft): boolean => !name && !description && Object.keys(canvas.nodes).length === 0;

const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([other]) => other !== key));

export const useFlowDraftStore = create<FlowDraftState>()(
  persist(
    (set) => ({
      drafts: {},
      seeds: {},
      start: (draft) => set((state) => ({ drafts: { ...Object.fromEntries(Object.entries(state.drafts).filter(([, other]) => !isEmptyDraft(other))), [draft.id]: draft } })),
      change: (id, change) => set((state) => (state.drafts[id] ? { drafts: { ...state.drafts, [id]: { ...state.drafts[id], ...change } } } : state)),
      drop: (id) => set((state) => ({ drafts: without(state.drafts, id) })),
      sow: (flowId, seed) => set((state) => (seed ? { seeds: { ...state.seeds, [flowId]: seed } } : flowId in state.seeds ? { seeds: without(state.seeds, flowId) } : state)),
    }),
    { name: "genara-flow-drafts" },
  ),
);
