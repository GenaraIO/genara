"use client";

import { Check, X } from "lucide-react";
import { useAssistantConfirm } from "../../confirm";
import { useT } from "@/i18n";
import styles from "./AssistantConfirm.module.scss";

export default function AssistantConfirm() {
  const t = useT("assistant");
  const pending = useAssistantConfirm((state) => state.pending);
  const approve = useAssistantConfirm((state) => state.approve);
  const reject = useAssistantConfirm((state) => state.reject);

  if (!pending) return null;

  return (
    <div className={styles.card} role="alertdialog" aria-label={pending.title}>
      <p className={styles.title}>{pending.title}</p>
      {pending.lines.length > 0 && (
        <ul className={styles.lines}>
          {pending.lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.reject} onClick={reject}>
          <X size={14} />
          {t("confirm.discard")}
        </button>
        <button type="button" className={`cta-button ${styles.approve}`} onClick={approve}>
          <Check size={14} />
          {t("confirm.create")}
        </button>
      </div>
    </div>
  );
}
