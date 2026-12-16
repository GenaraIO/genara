"use client";

import { create } from "zustand";

export type PendingWrite = {
  id: string;
  title: string;
  lines: string[];
};

type ConfirmState = {
  pending: PendingWrite | null;
  resolve: ((approved: boolean) => void) | null;
  approve: () => void;
  reject: () => void;
};

export const useAssistantConfirm = create<ConfirmState>((set, get) => ({
  pending: null,
  resolve: null,
  approve: () => {
    get().resolve?.(true);
    set({ pending: null, resolve: null });
  },
  reject: () => {
    get().resolve?.(false);
    set({ pending: null, resolve: null });
  },
}));

// Parks the tool loop until a human answers; nothing is written before that.
export function requestConfirmation(write: PendingWrite): Promise<boolean> {
  const state = useAssistantConfirm.getState();
  state.resolve?.(false);
  return new Promise<boolean>((resolve) => {
    useAssistantConfirm.setState({ pending: write, resolve });
  });
}

export function cancelConfirmation(): void {
  const { resolve } = useAssistantConfirm.getState();
  resolve?.(false);
  useAssistantConfirm.setState({ pending: null, resolve: null });
}
