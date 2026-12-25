/** What opens or appears at the edge of a list moves into view. */
export const showWhole = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });
