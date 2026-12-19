"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useT } from "@/i18n";
import type { TableIndex } from "@core/schemas/table";
import { flipIndexDirection, toggleIndexColumn } from "../../model";
import styles from "./IndexList.module.scss";

type Props = {
  indexes: TableIndex[];
  columns: { id: string; name: string }[];
  readOnly: boolean;
  onChange: (next: TableIndex[]) => void;
};

export default function IndexList({ indexes, columns, readOnly, onChange }: Props) {
  const t = useT("table");
  if (readOnly && indexes.length === 0) return null;

  const replaceAt = (position: number, next: TableIndex) => onChange(indexes.map((index, at) => (at === position ? next : index)));
  const add = () => onChange([...indexes, { unique: false, columns: [{ columnId: columns[0]!.id }] }]);

  return (
    <section className={styles.section} aria-label={t("indexes")}>
      <div className={styles.head}>
        <span className={styles.title}>{t("indexes")}</span>
        {!readOnly && (
          <button type="button" className="secondary-button small-button" disabled={columns.length === 0} onClick={add}>
            <Plus size={13} strokeWidth={2.2} />
            {t("addIndex")}
          </button>
        )}
      </div>
      {indexes.length === 0 && <p className={styles.empty}>{t("noIndexes")}</p>}
      {indexes.map((index, position) => {
        const number = position + 1;
        const chosen = index.columns.map((column) => column.columnId);
        const open = columns.filter((column) => !chosen.includes(column.id));
        const nameOf = (columnId: string) => columns.find((column) => column.id === columnId)?.name ?? columnId;
        return (
          <div key={position} className={styles.row}>
            <button
              type="button"
              className={index.unique ? styles.uniqueOn : styles.uniqueOff}
              aria-label={t("indexUniqueOf", { number })}
              aria-pressed={index.unique}
              disabled={readOnly}
              onClick={() => replaceAt(position, { ...index, unique: !index.unique })}>
              {t("unique")}
            </button>
            <div className={styles.chips} role="group" aria-label={t("indexColumnsOf", { number })}>
              {index.columns.map((column) => (
                <span key={column.columnId} className={styles.chosen}>
                  <button
                    type="button"
                    className={styles.chipName}
                    aria-label={t("indexColumn", { column: nameOf(column.columnId), number })}
                    aria-pressed
                    disabled={readOnly || index.columns.length === 1}
                    onClick={() => replaceAt(position, toggleIndexColumn(index, column.columnId))}>
                    {nameOf(column.columnId)}
                  </button>
                  <button
                    type="button"
                    className={styles.direction}
                    aria-label={t("indexDirection", { column: nameOf(column.columnId), number })}
                    aria-pressed={column.direction === "desc"}
                    disabled={readOnly}
                    onClick={() => replaceAt(position, flipIndexDirection(index, column.columnId))}>
                    {column.direction === "desc" ? <ArrowDown size={12} strokeWidth={2.2} /> : <ArrowUp size={12} strokeWidth={2.2} />}
                  </button>
                </span>
              ))}
              {!readOnly &&
                open.map((column) => (
                  <button
                    key={column.id}
                    type="button"
                    className={styles.available}
                    aria-label={t("indexColumn", { column: column.name, number })}
                    aria-pressed={false}
                    onClick={() => replaceAt(position, toggleIndexColumn(index, column.id))}>
                    {column.name}
                  </button>
                ))}
            </div>
            {!readOnly && (
              <button
                type="button"
                className={styles.remove}
                aria-label={t("removeIndex", { number })}
                onClick={() => onChange(indexes.filter((_, at) => at !== position))}>
                <Trash2 size={13} strokeWidth={2} />
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
