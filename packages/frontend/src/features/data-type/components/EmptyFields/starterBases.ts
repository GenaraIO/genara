import type { DataTypeResponse } from "@core/schemas/data-type";

// Names that read like a shared base: "BaseEntity", "AbstractUser", "Auditable", "Timestamps"; not "Order".
const BASE_LIKE_NAME = /^(base|abstract)|(entity|able|timestamps?)$/i;

/** Up to `limit` types worth offering as a base: the ones others build on most, then base-like names. */
export function pickStarterBases(
  candidates: DataTypeResponse[],
  dataTypes: DataTypeResponse[],
  limit = 3,
): DataTypeResponse[] {
  const uses = new Map<string, number>();
  for (const dataType of dataTypes) {
    for (const id of dataType.baseTypeIds ?? []) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const readUses = (dataType: DataTypeResponse) => uses.get(dataType.id) ?? 0;
  const used = candidates
    .filter((candidate) => readUses(candidate) > 0)
    .sort((a, b) => readUses(b) - readUses(a) || a.name.localeCompare(b.name));
  const baseLike = candidates.filter(
    (candidate) => readUses(candidate) === 0 && BASE_LIKE_NAME.test(candidate.name),
  );
  return [...used, ...baseLike].slice(0, limit);
}
