// Keeps the shape of a list answer but drops its entries, so a page shows its empty state.
export function emptyLists(value: unknown): unknown {
  if (Array.isArray(value)) return [];
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (Array.isArray(inner)) return [key, []];
      if ((key === "total" || key === "count") && typeof inner === "number") return [key, 0];
      if (key === "data" && inner && typeof inner === "object") return [key, emptyLists(inner)];
      return [key, inner];
    }),
  );
}
