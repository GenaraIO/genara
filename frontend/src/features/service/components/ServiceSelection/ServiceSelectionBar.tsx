"use client";

import { Copy, Trash2, X } from "lucide-react";
import { Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./ServiceSelection.module.scss";

interface ServiceSelectionBarProps {
  count: number;
  // How many services "select all" picks, the ones the filters show; unset once they are all selected.
  selectAllCount?: number;
  isBusy: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDone: () => void;
}

export default function ServiceSelectionBar({
  count,
  selectAllCount,
  isBusy,
  onSelectAll,
  onDeselectAll,
  onDuplicate,
  onDelete,
  onDone,
}: ServiceSelectionBarProps) {
  const t = useT("service");
  const isEmpty = count === 0;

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
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.action}
            disabled={isEmpty || isBusy}
            onClick={onDuplicate}>
            <Copy size={14} aria-hidden />
            {t("bulk.duplicate")}
          </button>
          <button
            type="button"
            className={`danger-button small-button ${styles.delete}`}
            disabled={isEmpty || isBusy}
            onClick={onDelete}>
            <Trash2 size={14} aria-hidden />
            {t("bulk.delete", { count })}
          </button>
        </div>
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
