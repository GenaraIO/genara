import type { MouseEvent } from "react";

/** What every canvas with cards has in common. */

/** What stays free around the picture: the tools and the zoom bar stand there. */
export const PADDING = { x: "32px", y: "60px" } as const;
export const ZOOM = { min: 0.15, max: 1.6 };
/** What moves less was a click. */
export const CLICK_DISTANCE = 4;

/** Shift chooses a card instead of following it; the browser would open a window. */
export function pickInstead(event: MouseEvent, pick: () => void): void {
  if (!event.shiftKey || !(event.target as Element).closest("a")) return;
  event.preventDefault();
  event.stopPropagation();
  pick();
}
