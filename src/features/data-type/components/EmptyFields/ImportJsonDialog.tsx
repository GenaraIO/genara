"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";
import { useModalDialog, type SelectOption } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import type { PrefilledField } from "../../types";
import { parseJsonFields, type InferredField } from "./inferFields";
import styles from "./EmptyFields.module.scss";

interface ImportJsonDialogProps {
  existingNames: string[];
  typeOptions: SelectOption[];
  onImport: (fields: PrefilledField[]) => void;
  onClose: () => void;
}

function ImportRow({ row, typeLabel }: { row: InferredField; typeLabel: string }) {
  const t = useT("dataType");
  const { field, note, skip } = row;
  return (
    <li className={`${styles.importRow} ${skip ? styles.importRowSkipped : ""}`.trim()}>
      <span className={styles.importName} title={field.name}>
        {field.name}
      </span>
      <span className={styles.importType}>
        {field.isArray ? t("empty.import.list", { type: typeLabel }) : typeLabel}
      </span>
      <span className={styles.importNote}>
        {skip ? t(`empty.import.skip.${skip}`) : note ? t(`empty.import.note.${note}`) : ""}
      </span>
    </li>
  );
}

/** Paste a JSON object, see the fields it describes, then add them in one go. */
export default function ImportJsonDialog({
  existingNames,
  typeOptions,
  onImport,
  onClose,
}: ImportJsonDialogProps) {
  const t = useT("dataType");
  const titleId = useId();
  const inputId = useId();
  const statusId = useId();
  const [text, setText] = useState("");
  const dialog = useModalDialog(onClose, { initialFocus: "textarea" });
  const result = parseJsonFields(text, existingNames);
  const rows = result.kind === "fields" ? result.fields : [];
  const addable = rows.filter((row) => !row.skip).map((row) => row.field);
  const typeLabels = new Map(typeOptions.map((option) => [option.value, option.label]));
  const isBroken = result.kind === "invalid" || result.kind === "notObject";

  return (
    <dialog className={styles.dialogBackdrop} aria-labelledby={titleId} {...dialog}>
      <div className={styles.dialog} onClick={(event) => event.stopPropagation()}>
        <header className={styles.dialogHeader}>
          <h3 id={titleId} className={styles.dialogTitle}>
            {t("empty.import.title")}
          </h3>
          <button
            type="button"
            className={styles.dialogClose}
            onClick={onClose}
            aria-label={t("close")}>
            <X size={16} />
          </button>
        </header>
        <label htmlFor={inputId} className={styles.dialogLabel}>
          {t("empty.import.label")}
        </label>
        <p className={styles.dialogHint}>{t("empty.import.hint")}</p>
        <textarea
          id={inputId}
          className={`input-secondary ${styles.jsonInput}`}
          rows={8}
          spellCheck={false}
          placeholder={t("empty.import.placeholder")}
          value={text}
          aria-invalid={isBroken}
          aria-describedby={statusId}
          onChange={(event) => setText(event.target.value)}
        />
        <div id={statusId} className={styles.importStatus} aria-live="polite">
          {isBroken && (
            <p className={styles.importError}>
              {errorText("ERR_CLIENT_FIELD_INVALID")} {t("empty.import.expected")}
            </p>
          )}
          {rows.length > 0 && (
            <>
              <p className={styles.importCount}>
                {t("empty.import.found", { count: addable.length })}
              </p>
              <ul className={styles.importList}>
                {rows.map((row) => (
                  <ImportRow
                    key={row.field.name}
                    row={row}
                    typeLabel={typeLabels.get(row.field.type) ?? row.field.type}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
        <footer className={styles.dialogFooter}>
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={addable.length === 0}
            onClick={() => onImport(addable)}>
            {t("empty.import.add", { count: addable.length })}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
