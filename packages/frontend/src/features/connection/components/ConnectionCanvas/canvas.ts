/** What every canvas with cards has in common. */

/** What stays free around the picture: the tools and the zoom bar stand there. */
export const PADDING = { x: "32px", y: "60px" } as const;
export const ZOOM = { min: 0.15, max: 1.6 };
/** What moves less was a click. */
export const CLICK_DISTANCE = 4;
