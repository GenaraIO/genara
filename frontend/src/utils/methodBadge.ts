// Class names come from `styles/http-methods.scss`; OPTIONS/HEAD fall back to the base badge.
const METHOD_BADGE_CLASS: Record<string, string> = {
  GET: "methodBadgeGet",
  POST: "methodBadgePost",
  PUT: "methodBadgePut",
  PATCH: "methodBadgePatch",
  DELETE: "methodBadgeDelete",
};

export const methodBadgeClassName = (method: string): string =>
  METHOD_BADGE_CLASS[method.toUpperCase()] ?? "";
