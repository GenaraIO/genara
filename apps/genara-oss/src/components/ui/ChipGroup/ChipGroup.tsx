"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./ChipGroup.module.scss";

export type ChipOption = {
  value: string;
  label: string;
  /** Names the chip for assistive technology when the visible label alone would be ambiguous. */
  ariaLabel?: string;
  /** Shown as `mixed` while the chip is not selected: a group switch whose members disagree. */
  mixed?: boolean;
  disabled?: boolean;
};

export type ChipGroupCustom = {
  /** The entries this person typed themselves, in the order they added them. */
  entries: string[];
  /** Returns an error to show under the input, or null when the entry was taken. */
  onAdd: (value: string) => string | null;
  onRemove: (value: string) => void;
  max: number;
  maxLength: number;
  placeholder?: string;
};

type ChipGroupProps = {
  id: string;
  label: string;
  hint?: string;
  optional?: boolean;
  options: ChipOption[];
  selected: string[];
  onToggle: (value: string) => void;
  custom?: ChipGroupCustom;
  error?: string;
  disabled?: boolean;
  /** Label and chips on one row, for a list of short rows such as a rights matrix. */
  inline?: boolean;
};

const normalise = (value: string) => value.trim().toLowerCase();

function ChipGroup({
  id,
  label,
  hint,
  optional,
  options,
  selected,
  onToggle,
  custom,
  error,
  disabled,
  inline,
}: ChipGroupProps) {
  const t = useT("ui");
  const [isAdding, setIsAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAdding) inputRef.current?.focus();
  }, [isAdding]);

  const atCapacity = custom ? custom.entries.length >= custom.max : false;
  // No `maxlength`: a hard cap silently truncates a paste; the schema rejects it on commit.
  const overLimit = !!custom && draft.trim().length > custom.maxLength;

  const closeInput = () => {
    setIsAdding(false);
    setDraft("");
    setAddError(null);
  };

  const commit = () => {
    if (!custom) return;
    const value = draft.trim();
    if (value === "") {
      closeInput();
      return;
    }

    // Typing "typescript" ticks the TypeScript chip instead of adding a private copy of it.
    const known = options.find(
      (option) => normalise(option.value) === normalise(value) || normalise(option.label) === normalise(value),
    );
    if (known) {
      if (!selected.includes(known.value)) onToggle(known.value);
      closeInput();
      return;
    }

    const failure = custom.onAdd(value);
    if (failure) {
      setAddError(failure);
      return;
    }
    // Closes on the entry that fills the group, so nobody types one more only to be refused.
    if (custom.entries.length + 1 >= custom.max) {
      closeInput();
      return;
    }
    setDraft("");
    setAddError(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeInput();
    }
  };

  return (
    <div className={`${styles.group} ${inline ? styles.groupInline : ""}`} data-layout={inline ? "inline" : undefined}>
      <div className={styles.header}>
        <span className={styles.label} id={`${id}-label`}>
          {label}
        </span>
        {optional && <span className={styles.optional}>{t("field.optional")}</span>}
        {hint && <span className={styles.hint}>{hint}</span>}
      </div>

      <div className={styles.chips} role="group" aria-labelledby={`${id}-label`}>
        {options.map((option) => {
          const isSelected = selected.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              className={`${styles.chip} ${isSelected ? styles.chipSelected : ""} ${option.mixed && !isSelected ? styles.chipMixed : ""}`}
              aria-pressed={option.mixed && !isSelected ? "mixed" : isSelected}
              aria-label={option.ariaLabel}
              disabled={disabled || option.disabled}
              onClick={() => onToggle(option.value)}>
              {option.label}
            </button>
          );
        })}

        {custom?.entries.map((entry) => (
          <span key={entry} className={`${styles.chip} ${styles.chipSelected} ${styles.chipCustom}`}>
            {entry}
            <button
              type="button"
              className={styles.removeButton}
              aria-label={t("chips.remove", { entry })}
              disabled={disabled}
              onClick={() => custom.onRemove(entry)}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}

        {custom && !atCapacity && !isAdding && (
          <button
            type="button"
            className={`${styles.chip} ${styles.addChip}`}
            disabled={disabled}
            onClick={() => setIsAdding(true)}>
            <Plus size={12} aria-hidden="true" />
            {t("chips.add")}
          </button>
        )}

        {custom && isAdding && (
          <input
            ref={inputRef}
            type="text"
            className={styles.addInput}
            value={draft}
            placeholder={custom.placeholder ?? t("chips.placeholder")}
            aria-label={t("chips.addTo", { label })}
            aria-invalid={!!addError}
            disabled={disabled}
            onChange={(event) => {
              setDraft(event.target.value);
              if (addError) setAddError(null);
            }}
            onKeyDown={handleKeyDown}
            onBlur={commit}
          />
        )}
      </div>

      {custom && (isAdding || custom.entries.length > 0) && (
        <p className={`${styles.counter} ${overLimit ? styles.counterOverLimit : ""}`}>
          {t("chips.ownCount", { count: custom.entries.length, max: custom.max })}
          {isAdding &&
            ` · ${t("chips.characters", { length: draft.trim().length, max: custom.maxLength })}`}
        </p>
      )}

      {(addError || error) && <span className={styles.error}>{addError ?? error}</span>}
    </div>
  );
}

export default ChipGroup;
