import { hasMessage, translate, type MessageKey } from "@/i18n";

type LayoutKey = MessageKey<"layout">;

// history-service writes one English sentence: `Created data type "Order"`, `… to version 3`.
const CHANGE_PATTERNS: [RegExp, LayoutKey][] = [
  // `Created|Updated|Deleted <entity> "<name>"`, entity being one or more lowercase words.
  [/^Created ([a-z ]+) "(.*)"$/, "notice.created"],
  [/^Updated ([a-z ]+) "(.*)"$/, "notice.updated"],
  [/^Deleted ([a-z ]+) "(.*)"$/, "notice.deleted"],
  // `Reverted <entity> "<name>" to version <n>`, n being digits only.
  [/^Reverted ([a-z ]+) "(.*)" to version (\d+)$/, "notice.reverted"],
  // `Duplicated <entity> "<name>" as "<copy>"`, with the copy name after the last ` as "`.
  [/^Duplicated ([a-z ]+) "(.*)" as "(.*)"$/, "notice.duplicatedAs"],
  // `Duplicated <entity> "<name>"` without a copy name.
  [/^Duplicated ([a-z ]+) "(.*)"$/, "notice.duplicated"],
];

/** The change sentence in the language of this browser, or null when its shape is unknown. */
export function localizeChangeSentence(sentence: string): string | null {
  for (const [pattern, key] of CHANGE_PATTERNS) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const entityKey = `entity.${match[1]}`;
    if (!hasMessage("layout", entityKey)) return null;
    const entity = translate("layout", entityKey as LayoutKey);
    const third = key === "notice.reverted" ? { version: match[3] } : { copy: match[3] };
    return translate("layout", key, { entity, name: match[2], ...third });
  }
  return null;
}
