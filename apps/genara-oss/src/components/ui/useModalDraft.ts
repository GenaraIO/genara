"use client";

import { useRef, type Dispatch, type SetStateAction } from "react";
import { create } from "zustand";

type Draft = Record<string, unknown>;

// Memory only, never persisted: a draft may hold a secret, and logout reloads the page.
const useDraftStore = create<{ drafts: Record<string, Draft> }>(() => ({ drafts: {} }));

export function useModalDraft(key: string) {
  const draft = useDraftStore((state) => state.drafts[key]);
  const initials = useRef<Draft>({});
  const setters = useRef<Record<string, Dispatch<SetStateAction<unknown>>>>({});

  const read = (current: Draft | undefined, name: string) =>
    current && name in current ? current[name] : initials.current[name];

  // Like useState: the initial value is taken once, a stored draft value wins over it.
  const field = <T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] => {
    if (!(name in initials.current))
      initials.current[name] = typeof initial === "function" ? (initial as () => T)() : initial;

    setters.current[name] ??= (next) =>
      useDraftStore.setState((state) => {
        const current = state.drafts[key];
        const value =
          typeof next === "function"
            ? (next as (previous: unknown) => unknown)(read(current, name))
            : next;
        return { drafts: { ...state.drafts, [key]: { ...current, [name]: value } } };
      });

    return [read(draft, name) as T, setters.current[name] as Dispatch<SetStateAction<T>>];
  };

  const discard = () =>
    useDraftStore.setState((state) => {
      if (!state.drafts[key]) return state;
      const { [key]: _dropped, ...drafts } = state.drafts;
      return { drafts };
    });

  return { field, discard };
}
