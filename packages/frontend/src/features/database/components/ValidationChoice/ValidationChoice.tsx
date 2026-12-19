"use client";

import type { DocumentValidation } from "@core/schemas/resource";
import { useT, type MessageKey } from "@/i18n";
import { Radio } from "@/components/ui";
import styles from "./ValidationChoice.module.scss";

type Props = { value: DocumentValidation; onChange: (value: DocumentValidation) => void; disabled?: boolean };

type Key = MessageKey<"database">;

const OPTIONS: { value: DocumentValidation; title: Key; text: Key; mongo: string | Key }[] = [
  { value: "strict", title: "validation.strict", text: "validation.strictText", mongo: "action: error" },
  { value: "warn", title: "validation.warn", text: "validation.warnText", mongo: "action: warn" },
  { value: "off", title: "validation.off", text: "validation.offText", mongo: "validation.noValidator" },
];

export default function ValidationChoice({ value, onChange, disabled }: Props) {
  const t = useT("database");
  return (
    <fieldset className={styles.group} disabled={disabled}>
      <legend className={styles.legend}>{t("validation.legend")}</legend>
      {OPTIONS.map((option) => (
        <label key={option.value} className={option.value === value ? styles.optionActive : styles.option}>
          <Radio.Input name="document-validation" checked={option.value === value} onChange={() => onChange(option.value)} />
          <Radio.Indicator />
          <span className={styles.text}>
            <span className={styles.title}>{t(option.title)}</span>
            <span className={styles.body}>{t(option.text)}</span>
          </span>
          <span className={styles.mongo}>
            {option.mongo.startsWith("validation.") ? t(option.mongo as Key) : option.mongo}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
