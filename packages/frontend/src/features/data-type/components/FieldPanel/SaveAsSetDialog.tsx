"use client";

import { useId, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Textbox, useModalDialog } from "@/components/ui";
import { errorText, resolveErrorText, useT } from "@/i18n";
import { createRuleSetSchema } from "@core/schemas/rule-set";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { fieldLimits } from "@/utils/validation";
import styles from "./FieldPanel.module.scss";

const LIMITS = fieldLimits(createRuleSetSchema.shape);
const NAME_CODE_PREFIX = "ERR_RULE_SET_NAME";

type SaveAsSetDialogProps = {
  defaultName: string;
  typeLabel: string;
  ruleCount: number;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
};

// A refused name belongs under the name box; anything else is a toast.
function readNameError(e: unknown): string | undefined {
  const fieldErrors = apiFieldErrors(e);
  if (fieldErrors.name) return fieldErrors.name;
  const code = apiErrorCode(e);
  return code?.startsWith(NAME_CODE_PREFIX) ? resolveErrorText(code) : undefined;
}

/** Names the new set; the field then follows it instead of holding the rules itself. */
export default function SaveAsSetDialog({
  defaultName,
  typeLabel,
  ruleCount,
  onSave,
  onClose,
}: SaveAsSetDialogProps) {
  const t = useT("dataTypeFields");
  const titleId = useId();
  const [name, setName] = useState(defaultName);
  const [nameError, setNameError] = useState("");
  const [isSaving, setSaving] = useState(false);
  const dialog = useModalDialog(onClose, { initialFocus: "input" });
  const trimmed = name.trim();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || isSaving) return;
    if (LIMITS.name !== undefined && trimmed.length > LIMITS.name) {
      setNameError(errorText("ERR_RULE_SET_NAME_TOO_LONG"));
      return;
    }
    setSaving(true);
    try {
      await onSave(trimmed);
    } catch (e) {
      setSaving(false);
      const refused = readNameError(e);
      if (refused) setNameError(refused);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_RULE_SET_SAVE_FAILED"));
    }
  };

  return (
    <dialog className={styles.dialogBackdrop} aria-labelledby={titleId} {...dialog}>
      <form
        className={styles.dialog}
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}>
        <header className={styles.dialogHeader}>
          <h3 id={titleId} className={styles.dialogTitle}>
            {t("ruleSet.dialogTitle")}
          </h3>
          <button
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label={t("ruleSet.close")}>
            <X size={16} aria-hidden />
          </button>
        </header>
        <p className={styles.dialogHint}>
          {t("ruleSet.dialogHint", { count: ruleCount, type: typeLabel })}
        </p>
        <Textbox.Root label={t("ruleSet.dialogName")} errorText={nameError}>
          <Textbox.InputWrapper hasError={!!nameError}>
            <Textbox.Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError("");
              }}
              aria-invalid={!!nameError}
              disabled={isSaving}
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.name} />
        </Textbox.Root>
        <footer className={styles.dialogFooter}>
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {t("ruleSet.cancel")}
          </button>
          <button
            type="submit"
            className="cta-button medium-button"
            disabled={!trimmed || isSaving}>
            {isSaving ? t("ruleSet.saving") : t("ruleSet.save")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
