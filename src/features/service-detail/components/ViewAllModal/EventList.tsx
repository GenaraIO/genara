"use client";

import { subscribersLabel, type EventRow } from "../../model";
import type { ServiceActions } from "../shared";
import { matchesEvent } from "./search";
import { useT } from "@/i18n";
import styles from "./ViewAllModal.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { rows: EventRow[]; query: string; actions: ServiceActions };

export default function EventList({ rows, query, actions }: Props) {
  const t = useT("serviceDetail");
  const matches = rows.filter((row) => matchesEvent(row, query));

  return (
    <div className={styles.modalList}>
      {matches.map((row) => (
        <button
          key={row.event.id}
          type="button"
          className={`${styles.modalRow} ${styles.modalRowTall} ${styles.modalEventGrid}`}
          title={row.event.name}
          onClick={() => actions.openEvent(row.event)}>
          <span className={shared.cellStack}>
            <span className={shared.monoName}>{row.event.name}</span>
            <span className={shared.cellMonoDim}>{row.emittedBy.join(", ")}</span>
          </span>
          <span className={shared.cellMono}>{row.payload}</span>
          <span className={`${row.subscribers ? shared.cellMuted : shared.cellDim} ${shared.alignRight}`}>
            {subscribersLabel(row.subscribers)}
          </span>
        </button>
      ))}
      {matches.length === 0 && <div className={shared.tableEmpty}>{t("list.noEvent")}</div>}
    </div>
  );
}
