"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import { buildMatrix, type AccessFilter, type AccessState, type By, type MatrixColumn, type MatrixRow } from "../../graph/access";
import type { Graph } from "@/features/graph/model";
import { EndMark, EndName, kindClass, KindMark } from "@/features/graph/components/KindMark";
import styles from "./AccessScreen.module.scss";

type Props = {
  graph: Graph;
  state: AccessState;
  /** Opens the lists at a caller or receiver, already filtered. */
  onOpen: (view: { by: By; of: string; unflowed: boolean }, filter?: Partial<AccessFilter>) => void;
};

const labelOf = (entry: MatrixRow | MatrixColumn): string => (entry.type === "service" ? entry.service!.name : entry.end!.label);

/** Who may use what at a glance; a cell opens the caller with this receiver. */
export default function AccessMatrix({ graph, state, onOpen }: Props) {
  const t = useT("connection");
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const { columns, rows, cellOf, possible } = useMemo(() => buildMatrix(graph, state, opened), [graph, state, opened]);
  const template = `220px repeat(${columns.length}, minmax(34px, 1fr))`;
  const toggle = (id: string) => setOpened(new Set(opened.has(id) ? [...opened].filter((entry) => entry !== id) : [...opened, id]));

  return (
    <div className={styles.matrix}>
      <button type="button" className={styles.matrixAll} onClick={() => setOpened(new Set(opened.size > 0 ? [] : graph.services.map((service) => service.id)))}>
        {t(opened.size > 0 ? "matrix.closeAll" : "matrix.openAll")}
      </button>
      <div className={styles.matrixScroll}>
        <div role="table" aria-label={t("matrix.label")} style={{ minWidth: 220 + columns.length * 34 }}>
          <div role="row" className={styles.matrixHead} style={{ gridTemplateColumns: template }}>
            <span role="columnheader">{t("matrix.corner")}</span>
            {columns.map((column) => (
              <span key={column.id} role="columnheader" className={column.startsGroup ? styles.groupStart : undefined}>
                <button type="button" title={labelOf(column)} onClick={() => onOpen({ by: "receiver", of: column.id, unflowed: false }, { onlyAllowed: true })}>
                  <KindMark type={column.type} size={12} />
                  <span>{labelOf(column)}</span>
                </button>
              </span>
            ))}
          </div>
          {rows.map((row) => (
            <div key={row.key} role="row" className={[styles.matrixRow, row.startsGroup ? styles.rowStart : "", row.type === "element" ? styles.matrixElement : ""].join(" ")} style={{ gridTemplateColumns: template }}>
              <span role="rowheader">
                {row.type === "service" && (
                  <button type="button" className={styles.fold} aria-expanded={opened.has(row.service!.id)} aria-label={t(opened.has(row.service!.id) ? "fold.close" : "fold.open", { name: row.service!.name })} onClick={() => toggle(row.service!.id)}>
                    <ChevronRight size={12} />
                  </button>
                )}
                <button type="button" className={styles.matrixName} title={labelOf(row)} onClick={() => onOpen({ by: "caller", of: row.key, unflowed: false }, { onlyAllowed: true })}>
                  {row.end ? (
                    <>
                      <EndMark end={row.end} size={13} />
                      <EndName end={row.end} />
                    </>
                  ) : (
                    <>
                      <KindMark type="service" size={13} />
                      <strong>{row.service!.name}</strong>
                    </>
                  )}
                </button>
              </span>
              {columns.map((column) => {
                const cell = cellOf(row, column);
                const pair = { from: labelOf(row), to: labelOf(column) };
                const start = column.startsGroup ? styles.groupStart : undefined;
                if (!cell && !possible(row, column)) return <span key={column.id} role="cell" className={start} aria-label={t("matrix.impossible", pair)} />;
                const label = cell ? `${t("matrix.cell", { ...pair, count: cell.count })}${cell.unflowed ? `, ${t("matrix.unflowed")}` : ""}` : t("matrix.blocked", pair);
                return (
                  <span key={column.id} role="cell" className={start}>
                    <button
                      type="button"
                      className={[styles.cell, cell ? `${styles.cellOn} ${kindClass(cell.kind)}` : "", cell?.unflowed ? styles.cellUnflowed : "", cell?.level === "readwrite" ? styles.cellStrong : ""].join(" ")}
                      aria-label={label}
                      title={label}
                      onClick={() => onOpen({ by: "caller", of: row.key, unflowed: false }, { query: labelOf(column), onlyAllowed: cell !== undefined })}>
                      {cell ? (column.type === "database" ? t(cell.level === "readwrite" ? "level.readwriteShort" : "level.readShort") : cell.count) : ""}
                    </button>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
