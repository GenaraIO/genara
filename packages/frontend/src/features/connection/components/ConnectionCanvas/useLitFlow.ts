"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";

/** The lit flow, kept in the address, so a link and the way back carry it; changing it is no new page. */
export function useLitFlow(): [string | undefined, (flowId?: string) => void] {
  const flowId = useSearchParams().get("flow") ?? undefined;
  const change = useCallback((next?: string) => {
    const query = new URLSearchParams(window.location.search);
    if (next) query.set("flow", next);
    else query.delete("flow");
    window.history.replaceState(null, "", `${window.location.pathname}${query.size > 0 ? `?${query.toString()}` : ""}`);
  }, []);
  return [flowId, change];
}
