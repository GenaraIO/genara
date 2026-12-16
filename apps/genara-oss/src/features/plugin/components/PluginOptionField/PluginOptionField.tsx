"use client";

import { useState } from "react";
import { Checkbox, Select } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import PluginPathsInput from "../PluginPathsInput/PluginPathsInput";
import PluginTextsInput from "../PluginTextsInput/PluginTextsInput";
import { isTextList } from "../../presentation";
import { checkTextValue } from "../../text-option";
import type { PluginOption, PluginOptionValue } from "../../types";
import styles from "./PluginOptionField.module.scss";

// Own component because the hook cannot sit behind the early returns below.
function NumberOption({
  option,
  value,
  disabled,
  onChange,
}: {
  option: Extract<PluginOption, { kind: "number" }>;
  value: PluginOptionValue | undefined;
  disabled: boolean;
  onChange: (value: PluginOptionValue) => void;
}) {
  const committed = value === undefined ? option.default : Number(value);
  // Clamp on blur, not per keystroke: `Number("")` is 0, so an emptied box would snap back to `min`.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = Number(draft);
    if (draft.trim() !== "" && !Number.isNaN(parsed)) {
      onChange(Math.min(option.max, Math.max(option.min, parsed)));
    }
    setDraft(null);
  };

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={`option-${option.key}`}>
        {option.label}
      </label>
      <input
        id={`option-${option.key}`}
        className={styles.numberInput}
        type="number"
        min={option.min}
        max={option.max}
        disabled={disabled}
        value={draft ?? String(committed)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      {option.description && <p className={styles.description}>{option.description}</p>}
    </div>
  );
}

// Own component for the draft: a value that does not fit stays in the box with its message and is not passed on.
function TextOption({
  option,
  value,
  disabled,
  onChange,
}: {
  option: Extract<PluginOption, { kind: "text" }>;
  value: PluginOptionValue | undefined;
  disabled: boolean;
  onChange: (value: PluginOptionValue) => void;
}) {
  const t = useT("plugin");
  const committed = typeof value === "string" ? value : option.default;
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? committed;
  const problem = draft === null ? null : checkTextValue(option, draft);

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={`option-${option.key}`}>
        {option.label}
      </label>
      <input
        id={`option-${option.key}`}
        className={styles.numberInput}
        type="text"
        maxLength={option.maxLength}
        placeholder={option.placeholder}
        disabled={disabled}
        value={shown}
        aria-invalid={problem !== null}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (checkTextValue(option, next) === null) onChange(next);
        }}
        onBlur={() => {
          if (problem === null) setDraft(null);
        }}
      />
      {problem ? (
        <p className={styles.description} role="alert">
          {errorText(problem === "too-long" ? "ERR_CLIENT_PLUGIN_TEXT_TOO_LONG" : "ERR_CLIENT_PLUGIN_TEXT_FORMAT", {
            value: shown,
            max: option.maxLength,
          })}{" "}
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              onChange(option.default);
            }}>
            {t("text.reset")}
          </button>
        </p>
      ) : (
        option.description && <p className={styles.description}>{option.description}</p>
      )}
    </div>
  );
}

interface PluginOptionFieldProps {
  option: PluginOption;
  value: PluginOptionValue | undefined;
  disabled?: boolean;
  // The value differs from the saved one: the option's change warning shows.
  changed?: boolean;
  onChange: (value: PluginOptionValue) => void;
}

export default function PluginOptionField({ changed = false, ...props }: PluginOptionFieldProps) {
  if (!changed || !props.option.changeWarning) return <OptionInput {...props} />;
  return (
    <div className={styles.field}>
      <OptionInput {...props} />
      <p className={styles.description} role="alert">
        {props.option.changeWarning}
      </p>
    </div>
  );
}

function OptionInput({
  option,
  value,
  disabled = false,
  onChange,
}: Omit<PluginOptionFieldProps, "changed">) {
  if (option.kind === "paths") {
    return (
      <PluginPathsInput
        option={option}
        value={isTextList(value) ? value : option.default}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (option.kind === "texts") {
    return (
      <PluginTextsInput
        option={option}
        value={isTextList(value) ? value : option.default}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (option.kind === "text") {
    return <TextOption option={option} value={value} disabled={disabled} onChange={onChange} />;
  }

  if (option.kind === "boolean") {
    return (
      <div className={`${styles.field} ${styles.checkboxField}`}>
        <Checkbox className={styles.checkbox}>
          <Checkbox.Input
            checked={value === undefined ? option.default : Boolean(value)}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
          />
          <Checkbox.Indicator />
          <Checkbox.Label>{option.label}</Checkbox.Label>
        </Checkbox>
        {option.description && <p className={styles.description}>{option.description}</p>}
      </div>
    );
  }

  if (option.kind === "number") {
    return (
      <NumberOption option={option} value={value} disabled={disabled} onChange={onChange} />
    );
  }

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={`option-${option.key}`}>
        {option.label}
      </label>
      <Select.Input
        id={`option-${option.key}`}
        className={styles.select}
        options={option.values.map((entry) => ({ value: entry.value, label: entry.label, hint: entry.description }))}
        disabled={disabled}
        value={value === undefined ? option.default : String(value)}
        onValueChange={onChange}
      />
      {option.description && <p className={styles.description}>{option.description}</p>}
    </div>
  );
}
