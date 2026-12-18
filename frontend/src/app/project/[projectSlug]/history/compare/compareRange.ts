import type { ActivityEntityType, ActivityFeedEntry } from "@/features/project";
import { translate } from "@/i18n";
import { actionVerb, toDiffLines } from "../ui/historyPresentation";

export type RangeChange = {
  key: string;
  entityType: ActivityEntityType;
  entityId: string;
  entityName: string;
  entries: ActivityFeedEntry[];
  actorIds: (string | null)[];
  laterCount: number;
  // The version to restore for a roll back to the start of the range; null when none exists.
  restoreVersion: number | null;
};

export type RangeGroup = { entityType: ActivityEntityType; changes: RangeChange[]; entryCount: number };

export type Transition = { before: string; after: string };

const keyOf = (entry: ActivityFeedEntry): string => `${entry.entityType}:${entry.entityId}`;

function inRange(entry: ActivityFeedEntry, from: number, to: number): boolean {
  const at = new Date(entry.createdAt).getTime();
  return at >= from && at <= to;
}

function toChange(key: string, inside: ActivityFeedEntry[], all: ActivityFeedEntry[], to: number): RangeChange {
  const newest = inside[0]!;
  const oldest = inside[inside.length - 1]!;
  const laterCount = all.filter(
    (entry) => keyOf(entry) === key && new Date(entry.createdAt).getTime() > to,
  ).length;
  const before = oldest.version - 1;
  return {
    key,
    entityType: newest.entityType,
    entityId: newest.entityId,
    entityName: newest.entityName,
    entries: inside,
    actorIds: [...new Set(inside.map((entry) => entry.actorId))],
    laterCount,
    // Neither a project nor a retired relation is reverted from here.
    restoreVersion: newest.entityType !== "PROJECT" && newest.entityType !== "RELATION" && before >= 1 ? before : null,
  };
}

// Entries arrive newest first; one row per entity, grouped by area in order of first appearance.
export function collectRange(entries: ActivityFeedEntry[], from: number, to: number): RangeGroup[] {
  const byEntity = new Map<string, ActivityFeedEntry[]>();
  for (const entry of entries) {
    if (!inRange(entry, from, to)) continue;
    const list = byEntity.get(keyOf(entry)) ?? [];
    list.push(entry);
    byEntity.set(keyOf(entry), list);
  }

  const groups = new Map<ActivityEntityType, RangeGroup>();
  for (const [key, inside] of byEntity) {
    const change = toChange(key, inside, entries, to);
    const group = groups.get(change.entityType) ?? { entityType: change.entityType, changes: [], entryCount: 0 };
    group.changes.push(change);
    group.entryCount += inside.length;
    groups.set(change.entityType, group);
  }
  return [...groups.values()];
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return translate("history", "notSet");
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function describeTransition(change: RangeChange): Transition {
  const newest = change.entries[0]!;
  const oldest = change.entries[change.entries.length - 1]!;
  const before = oldest.action === "CREATED" ? "—" : `v${oldest.version - 1}`;
  if (newest.action === "DELETED") return { before, after: actionVerb("DELETED") };
  if (oldest.action === "CREATED") return { before, after: actionVerb("CREATED") };

  const lines = change.entries.length === 1 ? toDiffLines(newest.diff) : [];
  const [only] = lines;
  const isPlainField = lines.length === 1 && newest.entityType !== "DATA_TYPE" && newest.entityType !== "ENDPOINT";
  if (!only || !isPlainField) return { before, after: `v${newest.version}` };
  const field = newest.diff?.[only.field];
  return { before: stringify(field?.from), after: stringify(field?.to) };
}

export function countAuthors(groups: RangeGroup[]): number {
  return new Set(groups.flatMap((group) => group.changes.flatMap((change) => change.actorIds))).size;
}

export function toLocalInput(date: Date): string {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}
