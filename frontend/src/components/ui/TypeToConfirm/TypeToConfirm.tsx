"use client";

import { useId } from "react";
import { useT } from "@/i18n";
import Textbox from "../Textbox/Textbox";
import styles from "./TypeToConfirm.module.scss";

interface TypeToConfirmProps {
  name: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export default function TypeToConfirm({ name, value, onChange, disabled }: TypeToConfirmProps) {
  const t = useT("ui");
  const labelId = useId();

  return (
    <div className={styles.field}>
      {/* Not a <label>: clicking one moves focus to the input and drops the double-click selection. */}
      <p className={styles.label} id={labelId}>
        {t.rich("typeToConfirm", { name: () => <span className={styles.copyName}>{name}</span> })}
      </p>
      <Textbox.Root>
        <Textbox.InputWrapper className="input-secondary">
          <Textbox.Input
            aria-labelledby={labelId}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            autoComplete="off"
            disabled={disabled}
          />
        </Textbox.InputWrapper>
      </Textbox.Root>
    </div>
  );
}
