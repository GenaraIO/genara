"use client";

import { CheckCheck, RotateCcw, Square } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./PluginBulkActions.module.scss";

interface PluginBulkActionsProps {
  disabled?: boolean;
  canReset: boolean;
  onEnableAll: () => void;
  onDisableAll: () => void;
  onReset: () => void;
}

export default function PluginBulkActions({
  disabled = false,
  canReset,
  onEnableAll,
  onDisableAll,
  onReset,
}: PluginBulkActionsProps) {
  const t = useT("plugin");
  return (
    <div className={styles.actions}>
      <button type="button" className={styles.action} disabled={disabled} onClick={onEnableAll}>
        <CheckCheck size={14} />
        {t("bulk.enableAll")}
      </button>
      <button type="button" className={styles.action} disabled={disabled} onClick={onDisableAll}>
        <Square size={14} />
        {t("bulk.disableAll")}
      </button>
      <button
        type="button"
        className={styles.action}
        disabled={disabled || !canReset}
        title={canReset ? t("bulk.discard") : t("bulk.nothing")}
        onClick={onReset}>
        <RotateCcw size={14} />
        {t("bulk.reset")}
      </button>
    </div>
  );
}
