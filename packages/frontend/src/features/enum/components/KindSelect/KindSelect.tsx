"use client";

import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import { ENUM_KINDS, type EnumKind } from "@core/schemas/enum";
import styles from "./KindSelect.module.scss";

type Props = {
  value: EnumKind;
  onChange: (kind: EnumKind) => void;
  disabled?: boolean;
  className?: string;
};

/** Whether an enum stores its values as text or as whole numbers, each with an example. */
export default function KindSelect({ value, onChange, disabled, className }: Props) {
  const t = useT("enum");
  const options = ENUM_KINDS.map((kind) => ({
    value: kind,
    label: t(`kind.${kind}`),
    hint: t(`kind.example_${kind}`),
  }));
  return (
    <div className={`${styles.kind} ${className ?? ""}`.trim()}>
      <Select.Root label={t("kind.label")}>
        <Select.Input
          value={value}
          options={options}
          disabled={disabled}
          onValueChange={(next) => onChange(next as EnumKind)}
        />
      </Select.Root>
      <p className={styles.hint}>{t(`kind.hint_${value}`)}</p>
    </div>
  );
}
