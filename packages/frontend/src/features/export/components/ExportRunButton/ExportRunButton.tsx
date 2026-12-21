"use client";

import { useCallback, useEffect, useRef } from "react";
import { FolderOutput, Loader2 } from "lucide-react";
import styles from "./ExportRunButton.module.scss";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { useExportRun } from "../../hooks";
import type { ExportRun } from "../../api";

export interface ExportRunButtonProps {
  begin: () => Promise<{ error: string | null; exportId: string | null }>;
  /** An export already running for this target, picked up from the caller's own list. */
  adopted?: ExportRun;
  disabled?: boolean;
  onStart?: () => void;
  onError?: (message: string) => void;
  className?: string;
}

// Always starts a fresh export; it renders into the project folder, as genara render does.
export default function ExportRunButton({
  begin,
  adopted,
  disabled = false,
  onStart,
  onError,
  className = "cta-button medium-button",
}: ExportRunButtonProps) {
  const t = useT("export");
  const { label, progress, busy, run, error, start } = useExportRun(begin, adopted);
  const announced = useRef<string | null>(null);

  const handleClick = useCallback(async () => {
    onStart?.();
    await start();
  }, [start, onStart]);

  useEffect(() => {
    if (run?.status !== "ready" || announced.current === run.id) return;
    announced.current = run.id;
    toast.success(t("button.ready"), { detail: run.folder ?? t("button.readyDetail") });
  }, [run, t]);

  // In an effect, not render: the caller sets state from this, and setState in a child's render is forbidden.
  useEffect(() => {
    if (error) onError?.(error);
  }, [error, onError]);

  const percent = progress === undefined ? undefined : Math.round(progress * 100);

  return (
    <div className={styles.wrap}>
      <button
        className={className}
        onClick={handleClick}
        disabled={busy || disabled}
        aria-live="polite"
        title={busy ? t("button.running") : undefined}>
        {busy ? (
          <Loader2 size={16} className={styles.spinner} aria-hidden="true" />
        ) : (
          <FolderOutput size={16} aria-hidden="true" />
        )}
        {label}
      </button>

      {busy && percent !== undefined && (
        <div
          className={styles.track}
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}>
          <div className={styles.fill} style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}
