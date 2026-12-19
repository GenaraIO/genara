"use client";

import { Trash2 } from "lucide-react";
import { translate, useT } from "@/i18n";
import type { CollectionResponse } from "@core/schemas/collection";
import { formatKeys, indexRows, secondsToDays, unindexedReferences, type IndexRow } from "../../model";
import styles from "./CollectionEditor.module.scss";

type Props = {
  collection: Pick<CollectionResponse, "fields" | "indexes">;
  onRemove: (name: string) => void;
  onIndexReference: (path: string) => void;
};

function whyOf(row: IndexRow): string {
  if (row.source === "builtin") return translate("collection", "indexes.why.builtin");
  if (row.source === "field") return translate("collection", "indexes.why.field");
  const parts = [
    row.keys.length > 1 ? translate("collection", "indexes.why.compound") : "",
    row.kind === "ttl" && row.expireAfterSeconds
      ? translate("collection", "indexes.why.ttl", { days: secondsToDays(row.expireAfterSeconds) })
      : "",
    row.kind === "text" ? translate("collection", "indexes.why.text") : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

export default function IndexTable({ collection, onRemove, onIndexReference }: Props) {
  const t = useT("collection");
  const rows = indexRows(collection);
  const suggestions = unindexedReferences(collection);
  return (
    <div className={styles.indexes}>
      <div className={styles.indexTable} role="table" aria-label={t("indexes.title")}>
        <div className={styles.indexHead} role="row">
          <span role="columnheader">{t("indexes.name")}</span>
          <span role="columnheader">{t("indexes.fields")}</span>
          <span role="columnheader">{t("indexes.kind")}</span>
          <span role="columnheader">{t("indexes.why")}</span>
          <span role="columnheader" aria-label={t("table.actions")} />
        </div>
        {rows.map((row) => (
          <div key={row.name} className={styles.indexRow} role="row">
            <span role="cell" className={styles.fieldName} title={row.name}>
              {row.name}
            </span>
            <span role="cell" className={styles.keys}>
              {formatKeys(row.keys)}
            </span>
            <span role="cell">
              <span className={row.kind === "unique" ? styles.kindUnique : styles.kind}>{t(`indexes.kind.${row.kind}`)}</span>
            </span>
            <span role="cell" className={styles.note}>
              {whyOf(row)}
            </span>
            <span role="cell" className={styles.actionCell}>
              {row.source === "own" && (
                <button type="button" className={styles.iconButton} aria-label={t("indexes.remove", { name: row.name })} onClick={() => onRemove(row.name)}>
                  <Trash2 size={13} />
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
      {suggestions.map((path) => (
        <div key={path} className={styles.suggestion}>
          <span>
            {t.rich("indexes.suggested", { code: (chunks) => <code>{chunks}</code> }, { path })}
          </span>
          <button type="button" className="secondary-button small-button" onClick={() => onIndexReference(path)}>
            {t("index.add")}
          </button>
        </div>
      ))}
      <p className={styles.footnote}>{t("indexes.footnote")}</p>
    </div>
  );
}
