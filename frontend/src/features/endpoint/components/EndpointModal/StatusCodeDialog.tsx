"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { Textbox, useModalDialog } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./EndpointModal.module.scss";
import { httpStatusColorVar, searchHttpStatus } from "@/utils/httpStatus";

interface Props {
  takenStatusCodes: Set<number>;
  onPick: (httpStatusCode: number) => void;
  onClose: () => void;
}

export default function StatusCodeDialog({ takenStatusCodes, onPick, onClose }: Props) {
  const t = useT("endpoint");
  const [query, setQuery] = useState("");
  const candidates = searchHttpStatus(query, takenStatusCodes);

  const dialog = useModalDialog(onClose);

  return (
    <dialog className={styles.dialogBackdrop} {...dialog}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <div className={styles.dialogHeader}>
          <h3 className={styles.dialogTitle}>{t("status.title")}</h3>
          <button className={styles.closeButton} onClick={onClose} aria-label={t("close")}>
            <X size={16} />
          </button>
        </div>

        <div className={styles.statusSearch}>
          <Textbox.InputWrapper>
            <Search size={14} className={styles.statusSearchIcon} />
            <Textbox.Input
              value={query}
              placeholder={t("status.placeholder")}
              aria-label={t("status.search")}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
            />
          </Textbox.InputWrapper>
        </div>

        <div className={styles.dialogList} role="listbox" aria-label={t("status.list")}>
          {candidates.length === 0 ? (
            <p className={styles.statusEmpty}>{t("status.noMatch", { query })}</p>
          ) : (
            candidates.map((status) => (
              <button
                key={status.code}
                type="button"
                role="option"
                aria-selected={false}
                className={styles.statusRow}
                onClick={() => {
                  onPick(status.code);
                  setQuery("");
                }}>
                <span
                  className={styles.statusBadge}
                  style={
                    { "--status-color": `var(${httpStatusColorVar(status.code)})` } as React.CSSProperties
                  }>
                  {status.code}
                </span>
                <span className={styles.statusLabel}>{status.label}</span>
                <span className={styles.statusDescription}>{status.description}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
}
