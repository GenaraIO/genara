"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

const TYPING_INPUTS = new Set(["text", "search", "email", "url", "password", "number", "tel"]);

// An "s" typed into a field is text, not the shortcut; a focused checkbox is no field.
const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA") return true;
  return target instanceof HTMLInputElement && TYPING_INPUTS.has(target.type);
};

interface SelectionOptions {
  // Ids of the endpoints that exist right now; a deleted one drops out of the selection by itself.
  endpointIds: string[];
  // Off while a dialog is open, so its Escape does not also end select mode.
  shortcuts: boolean;
}

export function useEndpointSelection({ endpointIds, shortcuts }: SelectionOptions) {
  const [isSelecting, setIsSelecting] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  const selectedIds = useMemo(() => endpointIds.filter((id) => checked.has(id)), [endpointIds, checked]);

  const start = useCallback(() => setIsSelecting(true), []);
  const stop = useCallback(() => {
    setIsSelecting(false);
    setChecked(new Set());
  }, []);

  const toggle = useCallback((id: string) => {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const replace = useCallback((ids: string[]) => setChecked(new Set(ids)), []);

  useEffect(() => {
    if (!shortcuts) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape" && isSelecting) stop();
      if (event.key.toLowerCase() === "s" && !isSelecting && !isTypingTarget(event.target)) start();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shortcuts, isSelecting, start, stop]);

  return { isSelecting, selectedIds, isChecked: (id: string) => checked.has(id), start, stop, toggle, replace };
}
