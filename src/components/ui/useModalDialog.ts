"use client";

import { useCallback, useRef, type SyntheticEvent } from "react";
import { useBackdropDismiss } from "./useBackdropDismiss";
import { popModal, pushModal } from "./modalStack";

interface Options {
  closeOnEscape?: boolean;
  dismissOnBackdrop?: boolean;
  /** Selector of what takes focus on open; without it showModal() picks the first focusable control. */
  initialFocus?: string;
}

export function useModalDialog(onDismiss: () => void, { closeOnEscape = true, dismissOnBackdrop = true, initialFocus }: Options = {}) {
  const opener = useRef<HTMLElement | null>(null);
  // The ref callback gets null on unmount, so the element has to be kept to pop it again.
  const current = useRef<HTMLDialogElement | null>(null);
  const backdrop = useBackdropDismiss(() => {
    if (dismissOnBackdrop) onDismiss();
  });

  const openDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (dialog) {
      current.current = dialog;
      if (!dialog.open) {
        opener.current = document.activeElement as HTMLElement | null;
        dialog.showModal();
        pushModal(dialog);
        if (initialFocus) dialog.querySelector<HTMLElement>(initialFocus)?.focus();
      }
      return;
    }
    if (current.current) popModal(current.current);
    current.current = null;
    opener.current?.focus?.();
    opener.current = null;
  }, [initialFocus]);

  return {
    ref: openDialog,
    ...backdrop,
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (closeOnEscape) onDismiss();
    },
  };
}
