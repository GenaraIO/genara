"use client";

import { RefObject, useCallback, useEffect, useState } from "react";

export type PopoverPosition = {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
};

export function usePopoverPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  maxHeight: number,
) {
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  const update = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < maxHeight && rect.top > spaceBelow;
    setPosition({
      left: rect.left,
      width: rect.width,
      ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    });
  }, [triggerRef, maxHeight]);

  useEffect(() => {
    // Drop the stale position on close, or a reopen paints one frame at the old coordinates.
    if (!open) {
      setPosition(null);
      return;
    }
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, update]);

  return position;
}
