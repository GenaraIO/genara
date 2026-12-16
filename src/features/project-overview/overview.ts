import type { ActivityAction, ActivityEntityType, ActivityFeedEntry } from "@/features/project";
import type { EndpointResponse } from "@/features/endpoint";
import type { EnvironmentVariable } from "@/features/environment-variable";
import type { Plugin } from "@/features/plugin";
import type { ExportHistoryEntry } from "@/features/export";
import { hasMessage, translate, type MessageKey } from "@/i18n";

export const plural = (count: number, singular: string, pluralForm = `${singular}s`): string =>
  `${count} ${count === 1 ? singular : pluralForm}`;

export const descriptionParagraphs = (description: string): string[] =>
  description
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

// No project default and at least one assigned service without its own override.
export const variablesWithoutValue = (variables: EnvironmentVariable[]): EnvironmentVariable[] =>
  variables.filter(
    (variable) =>
      variable.value === null &&
      (variable.serviceIds.length === 0 ||
        variable.serviceIds.some((serviceId) => variable.overrides[serviceId] === undefined)),
  );

export const endpointsWithoutDescription = (endpoints: EndpointResponse[]): EndpointResponse[] =>
  endpoints.filter((endpoint) => !endpoint.description?.trim());

export type AttentionItem =
  | { kind: "variables"; count: number; key: string }
  | { kind: "descriptions"; count: number }
  | { kind: "plugins"; count: number; pluginId: string; name: string; version: string }
  | { kind: "export-failed" };

export function attentionItems(input: {
  variables: EnvironmentVariable[];
  endpoints: EndpointResponse[];
  pluginUpdates: Plugin[];
  lastExport: ExportHistoryEntry | undefined;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  const missing = variablesWithoutValue(input.variables);
  if (missing.length > 0)
    items.push({ kind: "variables", count: missing.length, key: missing[0]!.key });
  if (input.lastExport?.status === "failed") items.push({ kind: "export-failed" });
  const undescribed = endpointsWithoutDescription(input.endpoints).length;
  if (undescribed > 0) items.push({ kind: "descriptions", count: undescribed });
  const [firstUpdate] = input.pluginUpdates;
  if (firstUpdate) {
    items.push({
      kind: "plugins",
      count: input.pluginUpdates.length,
      pluginId: firstUpdate.manifest.id,
      name: firstUpdate.manifest.displayName ?? firstUpdate.manifest.id,
      version: firstUpdate.manifest.version,
    });
  }
  return items;
}

export type ActivityGroup = {
  id: string;
  actorId: string | null;
  createdAt: string;
  entries: ActivityFeedEntry[];
};

const GROUP_WINDOW_MS = 10 * 60_000;

const belongsTogether = (group: ActivityGroup, entry: ActivityFeedEntry): boolean => {
  const last = group.entries[group.entries.length - 1]!;
  if (entry.correlationId && entry.correlationId === last.correlationId) return true;
  return (
    entry.actorId === group.actorId &&
    entry.entityType === last.entityType &&
    entry.action === last.action &&
    entry.entityId !== last.entityId &&
    new Date(last.createdAt).getTime() - new Date(entry.createdAt).getTime() <= GROUP_WINDOW_MS
  );
};

// Consecutive changes of one request or one burst collapse into a single row with "Show N changes".
export function groupActivity(entries: ActivityFeedEntry[]): ActivityGroup[] {
  const sorted = [...entries].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const groups: ActivityGroup[] = [];
  for (const entry of sorted) {
    const current = groups[groups.length - 1];
    if (current && belongsTogether(current, entry)) current.entries.push(entry);
    else
      groups.push({
        id: entry.id,
        actorId: entry.actorId,
        createdAt: entry.createdAt,
        entries: [entry],
      });
  }
  return groups;
}

type ActivityKey = MessageKey<"activity">;
const text = (key: string, params?: Record<string, string | number>) =>
  translate("activity", key as ActivityKey, params);

// The history service can be ahead of this build: an unknown type or action is shown by its name instead of crashing.
const verbOf = (action: ActivityAction): string =>
  hasMessage("activity", `verb.${action}`) ? text(`verb.${action}`) : action.toLowerCase();

const nounsOf = (entityType: ActivityEntityType): [string, string] => {
  if (hasMessage("activity", `noun.${entityType}`)) {
    return [text(`noun.${entityType}`), text(`nouns.${entityType}`)];
  }
  const name = entityType.toLowerCase().replaceAll("_", " ");
  return [name, `${name}s`];
};

// German puts the participle last ("hat … hinzugefügt"), so the templates may leave an empty noun behind.
// Collapses every run of whitespace to one space, e.g. the gap an empty noun leaves.
const squash = (sentence: string) => sentence.replace(/\s+/g, " ").trim();

export type ActivitySentence = { verb: string; subject?: string; suffix?: string };

// `self`: the viewer did it, so German conjugates for "du" ("Du hast …" instead of "… hat …").
export function describeEntry(entry: ActivityFeedEntry, self = false): ActivitySentence {
  const action = verbOf(entry.action);
  const template = self ? "entry.verbSelf" : "entry.verb";
  const verb = squash(text(template, { verb: action, noun: nounsOf(entry.entityType)[0] }));
  const suffix =
    entry.action === "REVERTED" && entry.revertedToVersion !== null
      ? text("entry.revertSuffix", { version: entry.revertedToVersion, verb: action })
      : text("entry.suffix", { verb: action });
  return { verb, subject: entry.entityName, suffix: suffix || undefined };
}

export function describeGroup(
  group: ActivityGroup,
  serviceNameOf: (entry: ActivityFeedEntry) => string | undefined,
  self = false,
): ActivitySentence {
  if (group.entries.length === 1) return describeEntry(group.entries[0]!, self);
  const template = self ? "group.verbSelf" : "group.verb";
  const types = new Set(group.entries.map((entry) => entry.entityType));
  const actions = new Set(group.entries.map((entry) => entry.action));
  const verb = actions.size === 1 ? verbOf(group.entries[0]!.action) : text("verb.changed");
  const count = group.entries.length;
  if (types.size > 1) {
    return { verb: squash(text(template, { verb, what: text("group.things", { count }), where: "" })) };
  }
  const [singular, pluralNoun] = nounsOf(group.entries[0]!.entityType);
  const services = new Set(group.entries.map(serviceNameOf));
  const [onlyService] = services;
  const where = services.size === 1 && onlyService ? text("group.where", { service: onlyService }) : "";
  const what = plural(count, singular || text("noun.endpoint"), pluralNoun);
  return { verb: squash(text(template, { verb, what, where })) };
}

const tagOf = (entityType: ActivityEntityType): string | undefined =>
  hasMessage("activity", `tag.${entityType}`) ? text(`tag.${entityType}`) : undefined;

// Read through a getter, so every lookup speaks the language of this browser.
export const ENTITY_TAGS = new Proxy({} as Record<ActivityEntityType, string>, {
  get: (_target, entityType) => (typeof entityType === "string" ? tagOf(entityType as ActivityEntityType) : undefined),
});

export function tagFor(
  group: ActivityGroup,
  serviceNameOf: (entry: ActivityFeedEntry) => string | undefined,
): string {
  const services = new Set(group.entries.map(serviceNameOf));
  const [onlyService] = services;
  if (services.size === 1 && onlyService) return onlyService;
  if (services.size > 1 && !services.has(undefined)) return text("services", { count: services.size });
  const types = new Set(group.entries.map((entry) => entry.entityType));
  const entityType = group.entries[0]!.entityType;
  return types.size === 1
    ? (ENTITY_TAGS[entityType] ?? nounsOf(entityType)[1])
    : text("changes", { count: group.entries.length });
}

export const countToday = (entries: ActivityFeedEntry[], now: Date = new Date()): number =>
  entries.filter((entry) => new Date(entry.createdAt).toDateString() === now.toDateString()).length;
