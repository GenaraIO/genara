"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";

/** One choice kept in the address, so a link and the way back carry it; changing it is no new page. */
export function useGraphQuery(name: "flow" | "element"): [string | undefined, (value?: string) => void] {
  const value = useSearchParams().get(name) ?? undefined;
  const change = useCallback(
    (next?: string) => {
      const query = new URLSearchParams(window.location.search);
      if (next) query.set(name, next);
      else query.delete(name);
      window.history.replaceState(null, "", `${window.location.pathname}${query.size > 0 ? `?${query.toString()}` : ""}`);
    },
    [name],
  );
  return [value, change];
}
