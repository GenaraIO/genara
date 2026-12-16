"use client";

import { useT } from "@/i18n";
import { typeSource, type TypeRow } from "../../model";
import type { ServiceActions } from "../shared";
import { matchesType } from "./search";
import styles from "./ViewAllModal.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { rows: TypeRow[]; query: string; actions: ServiceActions };

export default function TypeList({ rows, query, actions }: Props) {
  const t = useT("serviceDetail");
  const matches = rows.filter((row) => matchesType(row, query));

  return (
    <div className={styles.modalList}>
      {matches.map((row) => (
        <button
          key={row.dataType.id}
          type="button"
          className={`${styles.modalRow} ${styles.modalRowTall} ${styles.modalTypeGrid}`}
          title={row.dataType.name}
          onClick={() => actions.openType(row.dataType.id)}>
          <span className={shared.cellStack}>
            <span className={row.sharedWith === 0 ? shared.monoName : shared.monoNameMuted}>{row.dataType.name}</span>
            <span className={shared.cellMonoDim}>{row.preview}</span>
          </span>
          <span className={shared.cellSecondary}>{t("types.fields", { count: row.fieldCount })}</span>
          <span className={shared.cellSecondary}>{t("typesTab.endpoints", { count: row.usedIn })}</span>
          <span className={`${shared.cellMuted} ${shared.alignRight} ${shared.ellipsis}`}>{typeSource(row)}</span>
        </button>
      ))}
      {matches.length === 0 && <div className={shared.tableEmpty}>{t("list.noType")}</div>}
    </div>
  );
}
