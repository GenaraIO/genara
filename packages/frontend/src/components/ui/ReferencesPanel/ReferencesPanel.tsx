"use client";

import styles from "./ReferencesPanel.module.scss";
import { DEFAULT_LOCALE, useLocale, useT, type MessageKey } from "@/i18n";
import type { CanDeleteResult, ReferenceGroup } from "@core/schemas/reference-check";

interface ReferencesPanelProps {
  result: CanDeleteResult | undefined;
  isLoading: boolean;
}

const KEPT_TYPES = new Set(["endpoint-response", "database", "enum", "data-type", "field", "access-entry"]);

const GROUP_TYPES = new Set([
  "access-entry",
  "endpoint-response",
  "flow",
  "connection",
  "field",
  "endpoint",
  "event",
  "derived-data-type",
  "base-data-type",
  "relation",
  "function",
  "service",
  "table",
  "collection",
  "foreign-key",
  "collection-reference",
  "variable-association",
]);

export default function ReferencesPanel({ result, isLoading }: ReferencesPanelProps) {
  const t = useT("ui");
  const locale = useLocale();

  // The service words the group in English; another language names it by its type.
  const groupLabel = (group: ReferenceGroup) =>
    locale === DEFAULT_LOCALE || !GROUP_TYPES.has(group.type)
      ? group.label
      : t(`references.${group.type}` as MessageKey<"ui">);

  if (isLoading) {
    return <p className={styles.status}>{t("references.checking")}</p>;
  }

  const blocking = result && !result.canDelete ? result.references : [];
  const kept = result?.kept ?? [];
  if (blocking.length === 0 && kept.length === 0) return null;

  // A kept group is named by its own key: the blocking wording of the same type says something else.
  const keptLabel = (group: ReferenceGroup) =>
    locale === DEFAULT_LOCALE || !KEPT_TYPES.has(group.type)
      ? group.label
      : t(`references.kept.${group.type}` as MessageKey<"ui">);

  return (
    <div className={styles.panel}>
      {blocking.map((group) => (
        <div key={group.type} className={styles.group}>
          <p className={styles.groupLabel}>
            {groupLabel(group)} ({group.items.length})
          </p>
          <ul className={styles.itemList}>
            {group.items.map((item) => (
              <li key={item.id} className={styles.item}>
                {item.label}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {kept.length > 0 && (
        <div className={`${styles.group} ${styles.kept}`}>
          <p className={styles.groupLabel}>{t("references.kept")}</p>
          {kept.map((group) => (
            <div key={group.type} className={styles.group}>
              <p className={styles.keptLabel}>
                {keptLabel(group)} ({group.items.length})
              </p>
              <ul className={styles.itemList}>
                {group.items.map((item) => (
                  <li key={item.id} className={styles.item}>
                    {item.label}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
