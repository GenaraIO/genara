"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { AssistantField } from "./types";

type FieldRegistryState = {
  fields: Record<string, AssistantField>;
  register: (field: AssistantField) => void;
  unregister: (id: string) => void;
};

const useFieldRegistry = create<FieldRegistryState>((set) => ({
  fields: {},
  register: (field) => set((state) => ({ fields: { ...state.fields, [field.id]: field } })),
  unregister: (id) =>
    set((state) => {
      const { [id]: _removed, ...rest } = state.fields;
      return { fields: rest };
    }),
}));

export function useAssistantFields(): AssistantField[] {
  return Object.values(useFieldRegistry((state) => state.fields));
}

export function assistantFields(): AssistantField[] {
  return Object.values(useFieldRegistry.getState().fields);
}

export function assistantField(id: string): AssistantField | undefined {
  return useFieldRegistry.getState().fields[id];
}

type FieldBinding = {
  id: string;
  label: string;
  group: string;
  description?: string;
  value: string;
  // Without onChange the model sees the value as context but cannot fill it.
  onChange?: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
};

// Reads through a ref: no re-register on every keystroke, and the model never sees a stale closure.
export function useAssistantField({
  id,
  label,
  group,
  description,
  value,
  onChange,
  multiline = false,
  maxLength,
}: FieldBinding): void {
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const readOnly = !onChange;

  const register = useFieldRegistry((state) => state.register);
  const unregister = useFieldRegistry((state) => state.unregister);

  useEffect(() => {
    register({
      id,
      label,
      group,
      description,
      multiline,
      maxLength,
      readOnly,
      read: () => latest.current.value,
      write: (next) => latest.current.onChange?.(next),
    });
    return () => unregister(id);
  }, [id, label, group, description, multiline, maxLength, readOnly, register, unregister]);
}
