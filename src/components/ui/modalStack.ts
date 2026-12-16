"use client";

type Listener = () => void;

// No DOM API exposes top-layer order, so useModalDialog records each showModal() here.
const open: HTMLDialogElement[] = [];
const listeners = new Set<Listener>();

const emit = () => {
  for (const listener of listeners) listener();
};

export function pushModal(dialog: HTMLDialogElement): void {
  if (open.includes(dialog)) return;
  open.push(dialog);
  emit();
}

export function popModal(dialog: HTMLDialogElement): void {
  const at = open.indexOf(dialog);
  if (at === -1) return;
  open.splice(at, 1);
  emit();
}

export function subscribeModals(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Identity is stable while the stack does not change, which useSyncExternalStore requires.
export const topModal = (): HTMLDialogElement | null => open[open.length - 1] ?? null;

export const noModal = (): null => null;
