"use client";

import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { useT } from "@/i18n";
import { useModalDialog } from "../useModalDialog";
import styles from "./ConfirmDialog.module.scss";

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  // "neutral" for a far-reaching but reversible change; the red default is for real loss.
  tone?: "destructive" | "neutral";
  isBusy?: boolean;
  // The confirm button stays off until the caller allows it, e.g. until a name is typed.
  confirmDisabled?: boolean;
  closeOnEscape?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  // Extra content below the message — e.g. a ReferencesPanel previewing what blocks the delete.
  children?: ReactNode;
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = "destructive",
  isBusy,
  confirmDisabled,
  closeOnEscape = true,
  onCancel,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  const t = useT("ui");
  const titleId = useId();
  const dialog = useModalDialog(onCancel, { closeOnEscape });

  return (
    <dialog className={styles.backdrop} aria-labelledby={titleId} {...dialog}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h3 className={styles.title} id={titleId}>
            {title}
          </h3>
          <button className={styles.closeButton} onClick={onCancel} aria-label={t("close")}>
            <X size={16} />
          </button>
        </div>
        <p className={styles.text}>{message}</p>
        {children}
        <div className={styles.actions}>
          <button className="secondary-button small-button" onClick={onCancel}>
            {cancelLabel ?? t("confirm.keep")}
          </button>
          <button
            className={tone === "neutral" ? styles.confirmButton : styles.destructiveButton}
            onClick={onConfirm}
            disabled={isBusy || confirmDisabled}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
