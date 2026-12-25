import {
  Boxes,
  Braces,
  Code2,
  Clock,
  Cog,
  Cylinder,
  Database,
  Folder,
  GitBranch,
  Layers,
  Link2,
  ListChecks,
  Network,
  Puzzle,
  SlidersHorizontal,
  Table2,
  User,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { HTTP_METHODS, type HttpMethod } from "@core/utils/constants";
import type { ActivityAction, ActivityEntityType, FieldDiff } from "@/features/project";
import { hasMessage, translate, type MessageKey } from "@/i18n";

export function entityIcon(entityType: ActivityEntityType): LucideIcon {
  switch (entityType) {
    case "SERVICE":
      return Layers;
    case "DATA_TYPE":
      return Database;
    case "ENDPOINT":
      return Code2;
    case "PROJECT":
      return Folder;
    case "ENVIRONMENT_VARIABLE":
      return SlidersHorizontal;
    case "RELATION":
      return Link2;
    case "TABLE":
      return Table2;
    case "COLLECTION":
      return Braces;
    case "DATABASE":
      return Cylinder;
    case "EXTERNAL_TOOL":
      return Wrench;
    case "ENUM":
      return ListChecks;
    case "EVENT":
      return Zap;
    case "FUNCTION":
      return Cog;
    case "CRON_JOB":
      return Clock;
    case "FLOW":
      return GitBranch;
    case "CONNECTION":
      return Network;
    case "ACTOR":
      return User;
    case "WORKLOAD":
      return Boxes;
    case "PLUGIN":
      return Puzzle;
    default:
      return Layers;
  }
}

// Unknown types and actions from a newer history-service fall back to their raw name.
const historyText = (key: string, fallback: string): string =>
  hasMessage("history", key) ? translate("history", key as MessageKey<"history">) : fallback;

export function entityKindLabel(entityType: ActivityEntityType): string {
  return historyText(`kind.${entityType}`, entityType.toLowerCase());
}

export function actionVerb(action: ActivityAction): string {
  return historyText(`action.${action}`, action.toLowerCase());
}

export function actionTone(action: ActivityAction): "create" | "update" | "delete" | "revert" {
  switch (action) {
    case "CREATED":
      return "create";
    case "DELETED":
      return "delete";
    case "REVERTED":
      return "revert";
    default:
      return "update";
  }
}

// Only the viewer's own name is known (from /profiles/me); any other actor falls back to its id.
export function formatActor(
  actorId: string | null,
  viewer?: { userId: string; displayName: string | null; firstname: string; lastname: string },
): string {
  if (!actorId) return translate("history", "actor.system");
  // history-service pseudonymises a deleted account's entries to this literal id.
  if (actorId === "deleted-user") return translate("history", "actor.deleted");
  if (!viewer || viewer.userId !== actorId) return actorId;
  return viewer.displayName ?? `${viewer.firstname} ${viewer.lastname}`.trim();
}

// An endpoint's feed name is "METHOD /path"; split so the method renders as a badge.
export function parseEndpointName(entityName: string): { method: HttpMethod | null; path: string } {
  const trimmed = (entityName ?? "").trim();
  const parts = trimmed.split(/\s+/);
  const maybeMethod = parts[0]?.toUpperCase();
  if (parts.length > 1 && HTTP_METHODS.includes(maybeMethod as HttpMethod)) {
    return { method: maybeMethod as HttpMethod, path: parts.slice(1).join(" ") };
  }
  return { method: null, path: trimmed };
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export type DiffLine = {
  kind: "add" | "remove" | "change";
  field: string;
  from: string;
  to: string;
};

export function toDiffLines(diff: FieldDiff | null): DiffLine[] {
  if (!diff) return [];
  return Object.entries(diff).map(([field, change]) => {
    const from = stringifyValue(change?.from);
    const to = stringifyValue(change?.to);
    const isAdd = change?.from === null || change?.from === undefined;
    const isRemove = change?.to === null || change?.to === undefined;
    const kind: DiffLine["kind"] = isAdd ? "add" : isRemove ? "remove" : "change";
    return { kind, field, from, to };
  });
}
