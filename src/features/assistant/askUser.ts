"use client";

import { create } from "zustand";

export type ChoiceOption = {
  label: string;
  description?: string;
};

export type PendingChoice = {
  id: string;
  question: string;
  options: ChoiceOption[];
  multiSelect: boolean;
};

type AskState = {
  pending: PendingChoice | null;
  resolve: ((answer: string[] | null) => void) | null;
  answer: (labels: string[]) => void;
  dismiss: () => void;
};

export const useAssistantAsk = create<AskState>((set, get) => ({
  pending: null,
  resolve: null,
  answer: (labels) => {
    get().resolve?.(labels);
    set({ pending: null, resolve: null });
  },
  dismiss: () => {
    get().resolve?.(null);
    set({ pending: null, resolve: null });
  },
}));

export function requestChoice(choice: PendingChoice): Promise<string[] | null> {
  const state = useAssistantAsk.getState();
  state.resolve?.(null);
  return new Promise((resolve) => {
    useAssistantAsk.setState({ pending: choice, resolve });
  });
}

export function cancelChoice(): void {
  const { resolve } = useAssistantAsk.getState();
  resolve?.(null);
  useAssistantAsk.setState({ pending: null, resolve: null });
}
