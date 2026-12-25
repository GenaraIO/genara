/** The sides that move: `e` and `s` alone, or two of them at a corner. */
export const GRIPS = ["n", "e", "s", "w", "ne", "nw", "se", "sw"] as const;
export type Grip = (typeof GRIPS)[number];
export type Frame = { left: number; top: number; w: number; h: number };

type Limits = { min: { w: number; h: number }; within: { w: number; h: number }; margin: number };

const between = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/** The frame after a side was pulled: the side across stays where it is, and all of it on the screen. */
export function resized({ left, top, w, h }: Frame, grip: Grip, dx: number, dy: number, { min, within, margin }: Limits): Frame {
  const right = left + w;
  const bottom = top + h;
  const x = grip.includes("w") ? between(left + dx, margin, right - min.w) : left;
  const y = grip.includes("n") ? between(top + dy, margin, bottom - min.h) : top;
  const x2 = grip.includes("e") ? between(right + dx, left + min.w, within.w - margin) : right;
  const y2 = grip.includes("s") ? between(bottom + dy, top + min.h, within.h - margin) : bottom;
  return { left: x, top: y, w: x2 - x, h: y2 - y };
}
