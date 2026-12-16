"use client";

import { useSyncExternalStore } from "react";

// Hash (`#import+settings/integrations`), not a query: useSearchParams forces client rendering.
export type ModalRoute = {
  name: string;
  /** The part after the slash: which settings section, which tab. */
  detail?: string;
};

const parse = (hash: string): ModalRoute[] =>
  hash
    .replace(/^#/, "")
    .split("+")
    .filter((part) => part !== "")
    .map((part) => {
      const cut = part.indexOf("/");
      return cut === -1
        ? { name: decodeURIComponent(part) }
        : {
            name: decodeURIComponent(part.slice(0, cut)),
            detail: decodeURIComponent(part.slice(cut + 1)),
          };
    });

const format = (stack: ModalRoute[]): string =>
  stack
    .map((route) =>
      route.detail === undefined || route.detail === ""
        ? encodeURIComponent(route.name)
        : `${encodeURIComponent(route.name)}/${encodeURIComponent(route.detail)}`,
    )
    .join("+");

/** `/projects#settings/integrations` — for a push that leaves the page and opens a modal there. */
export const withModals = (path: string, ...stack: ModalRoute[]): string => {
  const hash = format(stack);
  return hash === "" ? path : `${path}#${hash}`;
};

// pushState fires neither hashchange nor popstate, so writers say so themselves.
const listeners = new Set<() => void>();
const announce = () => {
  for (const listener of listeners) listener();
};

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
};

const readHash = () => (typeof window === "undefined" ? "" : window.location.hash);
const noHash = () => "";

function write(stack: ModalRoute[], mode: "push" | "replace") {
  const hash = format(stack);
  const url = `${window.location.pathname}${window.location.search}${hash === "" ? "" : `#${hash}`}`;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
  announce();
}

export const currentModals = (): ModalRoute[] => parse(readHash());

/** Stacks the modal on top, so a dialog opened from another returns to it when it closes. */
export function openModal(name: string, detail?: string) {
  const stack = currentModals().filter((route) => route.name !== name);
  write([...stack, detail === undefined ? { name } : { name, detail }], "push");
}

/** Changes an open modal's section without a history entry; a no-op when it is closed. */
export function moveModal(name: string, detail: string) {
  const stack = currentModals();
  if (!stack.some((route) => route.name === name)) return;
  write(
    stack.map((route) => (route.name === name ? { name, detail } : route)),
    "replace",
  );
}

export function closeModal(name: string) {
  write(
    currentModals().filter((route) => route.name !== name),
    "push",
  );
}

export function useModalOpen(name: string): boolean {
  const hash = useSyncExternalStore(subscribe, readHash, noHash);
  return parse(hash).some((route) => route.name === name);
}

/** The section a modal is on, or null when it is closed. An open modal with no section is "". */
export function useModalDetail(name: string): string | null {
  const hash = useSyncExternalStore(subscribe, readHash, noHash);
  const found = parse(hash).find((route) => route.name === name);
  return found === undefined ? null : (found.detail ?? "");
}
