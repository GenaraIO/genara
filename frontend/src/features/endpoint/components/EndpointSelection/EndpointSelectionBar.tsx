"use client";

import { Trash2, X } from "lucide-react";
import { Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./EndpointSelection.module.scss";

interface EndpointSelectionBarProps {
  count: number;
  // How many endpoints "select all" picks, the ones the filters show; unset once they are all selected.
  selectAllCount?: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDelete: () => void;
  onDone: () => void;
}

export default function EndpointSelectionBar({
  count,
  selectAllCount,
  onSelectAll,
  onDeselectAll,
  onDelete,
  onDone,
}: EndpointSelectionBarProps) {
  const t = useT("endpoint");

  return (
    <div className={styles.dock}>
      <div className={styles.bar} role="toolbar" aria-label={t("bulk.label")}>
        <span className={styles.count} aria-live="polite">
          {t("bulk.selected", { count })}
        </span>
        {selectAllCount !== undefined ? (
          <button type="button" className={styles.selectAll} onClick={onSelectAll}>
            {t("bulk.selectAll", { count: selectAllCount })}
          </button>
        ) : (
          count > 0 && (
            <button type="button" className={styles.selectAll} onClick={onDeselectAll}>
              {t("bulk.deselectAll")}
            </button>
          )
        )}
        <span className={styles.divider} aria-hidden />
        <button
          type="button"
          className={`danger-button small-button ${styles.delete}`}
          disabled={count === 0}
          onClick={onDelete}>
          <Trash2 size={14} aria-hidden />
          {t("bulk.delete", { count })}
        </button>
        <span className={`${styles.divider} ${styles.closeDivider}`} aria-hidden />
        <Tooltip>
          <Tooltip.Trigger>
            <button
              type="button"
              className={styles.close}
              aria-label={t("bulk.close")}
              onClick={onDone}>
              <X size={15} aria-hidden />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Content>{t("bulk.closeHint")}</Tooltip.Content>
        </Tooltip>
      </div>
    </div>
  );
}
