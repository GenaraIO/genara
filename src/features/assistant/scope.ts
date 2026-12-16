"use client";

import { create } from "zustand";

type ScopeState = {
  projectId: string;
  setProjectId: (projectId: string) => void;
};

// Not useProjectId(): the assistant also runs outside project routes, where that hook throws.
export const useAssistantScope = create<ScopeState>((set) => ({
  projectId: "",
  setProjectId: (projectId) => set({ projectId }),
}));
