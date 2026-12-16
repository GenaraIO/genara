import type { ActivityEntityType, ActivityFeedEntry } from "@/features/project";
import { intlLocale, translate } from "@/i18n";
import { actionVerb, entityKindLabel, toDiffLines } from "./historyPresentation";
import { dataTypeDiffSummary, toDataTypeDiff } from "./dataTypeDiffPresentation";
import { endpointDiffSummary, toEndpointDiff, type TypeNameResolver } from "./endpointDiffPresentation";

export type ChangeLine = { kind: "add" | "remove" | "change"; text: string };

export type ChangeTitle = { kind: string; name: string; verb: string };

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function changeTitle(entry: ActivityFeedEntry): ChangeTitle {
  const verb = actionVerb(entry.action);
  return {
    kind: capitalize(entityKindLabel(entry.entityType)),
    name: entry.entityName,
    verb:
      entry.action === "REVERTED" && entry.revertedToVersion !== null
        ? translate("history", "revertedTo", { verb, version: entry.revertedToVersion })
        : verb,
  };
}

// A plain field change becomes a removed and an added line, the way a code diff shows it.
export function changeLines(entry: ActivityFeedEntry, resolve: TypeNameResolver): ChangeLine[] {
  if (entry.entityType === "DATA_TYPE") return toDataTypeDiff(entry.diff, resolve).lines;
  if (entry.entityType === "ENDPOINT") return toEndpointDiff(entry.diff, resolve).lines;
  return toDiffLines(entry.diff).flatMap((line): ChangeLine[] => {
    if (line.kind === "add") return [{ kind: "add", text: `${line.field}: ${line.to}` }];
    if (line.kind === "remove") return [{ kind: "remove", text: `${line.field}: ${line.from}` }];
    return [
      { kind: "remove", text: `${line.field}: ${line.from}` },
      { kind: "add", text: `${line.field}: ${line.to}` },
    ];
  });
}

export function changeSummary(entry: ActivityFeedEntry, resolve: TypeNameResolver): string {
  if (entry.entityType === "DATA_TYPE") return dataTypeDiffSummary(entry.diff, resolve);
  if (entry.entityType === "ENDPOINT") return endpointDiffSummary(entry.diff, resolve);
  const fields = Object.keys(entry.diff ?? {});
  return fields.length > 0 ? fields.join(", ") : "";
}

export function countLines(lines: ChangeLine[]): { added: number; removed: number } {
  return {
    added: lines.filter((line) => line.kind !== "remove").length,
    removed: lines.filter((line) => line.kind !== "add").length,
  };
}

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" });
}

export type RevertPlan =
  | { kind: "restore"; version: number; label: string; note: string }
  | { kind: "remove"; label: string; note: string }
  | { kind: "none"; note: string };

const REMOVABLE: ReadonlySet<ActivityEntityType> = new Set([
  "SERVICE",
  "DATA_TYPE",
  "ENDPOINT",
  "ENVIRONMENT_VARIABLE",
]);

// A v1 creation has no earlier version: undoing it deletes the entity, and only while nothing changed it since.
export function revertPlan(entry: ActivityFeedEntry, history: ActivityFeedEntry[]): RevertPlan {
  const kind = entityKindLabel(entry.entityType);
  if (entry.entityType === "PROJECT")
    return { kind: "none", note: translate("history", "plan.projectNote") };
  if (entry.entityType === "RELATION")
    return { kind: "none", note: translate("history", "plan.relationNote") };

  const newer = history.filter(
    (other) =>
      other.entityType === entry.entityType && other.entityId === entry.entityId && other.version > entry.version,
  ).length;

  if (newer > 0) {
    return {
      kind: "restore",
      version: entry.version,
      label: translate("history", "plan.revertHere"),
      note: translate("history", "plan.revertHereNote", { kind, version: entry.version, count: newer }),
    };
  }
  if (entry.version > 1) {
    return {
      kind: "restore",
      version: entry.version - 1,
      label: translate("history", "plan.undo"),
      note: translate("history", "plan.undoNote", { kind, version: entry.version - 1 }),
    };
  }
  if (REMOVABLE.has(entry.entityType))
    return {
      kind: "remove",
      label: translate("history", "plan.undo"),
      note: translate("history", "plan.removeNote", { kind }),
    };
  return { kind: "none", note: translate("history", "plan.noneNote", { kind }) };
}

// An endpoint is deleted through its service, so without the service there is no undo for its creation.
export function usableRevertPlan(
  entry: ActivityFeedEntry,
  history: ActivityFeedEntry[],
  endpointServiceId: string | undefined,
): RevertPlan {
  const plan = revertPlan(entry, history);
  if (plan.kind === "remove" && entry.entityType === "ENDPOINT" && !endpointServiceId)
    return { kind: "none", note: translate("history", "plan.noService") };
  return plan;
}
