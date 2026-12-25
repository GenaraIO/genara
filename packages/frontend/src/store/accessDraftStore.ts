import { create } from "zustand";
import type { Level } from "@/features/connection/graph/access";

type Edits = Readonly<Record<string, Level>>;

interface AccessDraftState {
  /** The unsaved changes of the access tab per project, by pair; they stay while the graph or a flow is looked at. */
  drafts: Readonly<Record<string, Edits>>;
  setEdits: (projectId: string, edits: Edits) => void;
}

export const useAccessDraftStore = create<AccessDraftState>()((set) => ({
  drafts: {},
  setEdits: (projectId, edits) => set((state) => ({ drafts: { ...state.drafts, [projectId]: edits } })),
}));
