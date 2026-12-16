"use client";

import { useSyncExternalStore } from "react";

export type Viewport = "desktop" | "tablet" | "mobile";

const MOBILE_QUERY = "(max-width: 767px)";
const TABLET_QUERY = "(max-width: 1023px)";

const canMatch = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

function subscribe(onChange: () => void) {
  if (!canMatch()) return () => {};
  const queries = [window.matchMedia(MOBILE_QUERY), window.matchMedia(TABLET_QUERY)];
  for (const query of queries) query.addEventListener("change", onChange);
  return () => {
    for (const query of queries) query.removeEventListener("change", onChange);
  };
}

function readViewport(): Viewport {
  if (!canMatch()) return "desktop";
  if (window.matchMedia(MOBILE_QUERY).matches) return "mobile";
  return window.matchMedia(TABLET_QUERY).matches ? "tablet" : "desktop";
}

/** Which layout of the editor fits the window; the panel and the field list differ, not just their size. */
export function useViewport(): Viewport {
  return useSyncExternalStore(subscribe, readViewport, () => "desktop");
}
