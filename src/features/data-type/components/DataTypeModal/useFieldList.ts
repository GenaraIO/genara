"use client";

import { useState } from "react";
import type { Field, PrefilledField } from "./types";

type Options = {
  initialFields: () => Field[];
  // Called with the ids whose server errors no longer apply.
  onFieldsChanged?: (ids: string[]) => void;
};

const moveItem = <T>(list: T[], from: number, to: number): T[] => {
  if (from < 0 || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item!);
  return next;
};

/** The own fields of the form and the operations on them. */
export function useFieldList({ initialFields, onFieldsChanged }: Options) {
  const [fields, setFields] = useState<Field[]>(initialFields);

  const insert = (field: PrefilledField, index: number, id = crypto.randomUUID()): string => {
    setFields((prev) => {
      const next = [...prev];
      next.splice(Math.max(0, Math.min(index, next.length)), 0, { ...field, id });
      return next;
    });
    return id;
  };

  const append = (field: PrefilledField) => insert(field, fields.length);

  // One index per field: inserting them all at the same end would reverse their order.
  const appendAll = (list: PrefilledField[]) =>
    list.map((field, offset) => insert(field, fields.length + offset));

  const update = (id: string, patch: Partial<Field>) => {
    onFieldsChanged?.([id]);
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const remove = (ids: string[]) => {
    onFieldsChanged?.(ids);
    const gone = new Set(ids);
    setFields((prev) => prev.filter((f) => !gone.has(f.id)));
  };

  // Ascending, so each field lands where it stood before the others came back.
  const restore = (entries: { field: Field; index: number }[]) => {
    for (const { field, index } of [...entries].sort((a, b) => a.index - b.index)) {
      const { id, ...rest } = field;
      insert(rest, index, id);
    }
  };

  const move = (id: string, toIndex: number) =>
    setFields((prev) =>
      moveItem(
        prev,
        prev.findIndex((f) => f.id === id),
        toIndex,
      ),
    );

  return { fields, append, appendAll, update, remove, restore, move };
}
