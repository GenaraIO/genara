"use client";

import { useRef, type MouseEvent } from "react";

export function useBackdropDismiss(onDismiss: () => void) {
  const pressedBackdrop = useRef(false);
  const releasedBackdrop = useRef(false);

  return {
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      // An open menu inside closes itself on this press; only the next one dismisses the modal.
      const menuOpen = !!event.currentTarget.querySelector('[aria-haspopup][aria-expanded="true"]');
      pressedBackdrop.current = event.target === event.currentTarget && !menuOpen;
    },
    onMouseUp: (event: MouseEvent<HTMLElement>) => {
      releasedBackdrop.current = event.target === event.currentTarget;
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      const onBackdrop =
        event.target === event.currentTarget && pressedBackdrop.current && releasedBackdrop.current;
      pressedBackdrop.current = false;
      releasedBackdrop.current = false;
      if (onBackdrop) onDismiss();
    },
  };
}
