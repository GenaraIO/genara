import { describeEntry } from "@/features/project-overview";
import type { ActivityFeedEntry } from "@/features/project";

function belongsToService(entry: ActivityFeedEntry, serviceId: string, endpointIds: Set<string>): boolean {
  if (entry.entityType === "SERVICE") return entry.entityId === serviceId;
  if (entry.entityType === "ENDPOINT") return endpointIds.has(entry.entityId);
  return false;
}

const newestFirst = (a: ActivityFeedEntry, b: ActivityFeedEntry) =>
  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

export const serviceActivity = (
  entries: ActivityFeedEntry[],
  serviceId: string,
  endpointIds: Set<string>,
): ActivityFeedEntry[] => entries.filter((entry) => belongsToService(entry, serviceId, endpointIds)).sort(newestFirst);

export function describeChange(entry: ActivityFeedEntry, self = false): string {
  const { verb, subject, suffix } = describeEntry(entry, self);
  return [verb, subject, suffix].filter(Boolean).join(" ");
}
