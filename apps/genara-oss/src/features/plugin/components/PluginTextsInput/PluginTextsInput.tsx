"use client";

import { useState, type KeyboardEvent } from "react";
import { RotateCcw, X } from "lucide-react";
import { errorText, useT } from "@/i18n";
import { checkTextValue } from "../../text-option";
import type { TextsPluginOption } from "../../types";
import styles from "../PluginPathsInput/PluginPathsInput.module.scss";

interface PluginTextsInputProps {
  option: TextsPluginOption;
  value: string[];
  disabled?: boolean;
  onChange: (value: string[]) => void;
}

export default function PluginTextsInput({ option, value, disabled = false, onChange }: PluginTextsInputProps) {
  const t = useT("plugin");
  const [pending, setPending] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isFull = value.length >= option.maxEntries;
  const isDefault =
    value.length === option.default.length && value.every((entry, index) => entry === option.default[index]);

  const commit = (raw: string) => {
    const entry = raw.trim();
    if (entry === "") return;

    const problem = checkTextValue(option, entry);
    if (problem) {
      setError(
        errorText(problem === "too-long" ? "ERR_CLIENT_PLUGIN_TEXT_TOO_LONG" : "ERR_CLIENT_PLUGIN_TEXT_FORMAT", {
          value: entry,
          max: option.maxLength,
        }),
      );
      return;
    }
    if (value.includes(entry)) {
      setError(errorText("ERR_CLIENT_PLUGIN_PATH_DUPLICATE", { value: entry }));
      return;
    }

    setError(null);
    setPending("");
    onChange([...value, entry]);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(pending);
      return;
    }
    if (event.key === "Backspace" && pending === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <span className={styles.label}>{option.label}</span>
        <div className={styles.labelActions}>
          <span className={styles.counter}>
            {value.length}/{option.maxEntries}
          </span>
          {!isDefault && (
            <button
              type="button"
              className={styles.resetButton}
              disabled={disabled}
              title={t("texts.restore")}
              onClick={() => {
                setError(null);
                onChange([...option.default]);
              }}>
              <RotateCcw size={12} />
              {t("paths.defaults")}
            </button>
          )}
        </div>
      </div>

      <div className={`${styles.chipBox} ${error ? styles.chipBoxError : ""}`}>
        {value.map((entry) => (
          <span key={entry} className={styles.chip}>
            <code>{entry}</code>
            <button
              type="button"
              className={styles.chipRemove}
              disabled={disabled}
              aria-label={t("texts.remove", { entry })}
              onClick={() => {
                setError(null);
                onChange(value.filter((item) => item !== entry));
              }}>
              <X size={11} />
            </button>
          </span>
        ))}

        <input
          className={styles.input}
          value={pending}
          maxLength={option.maxLength}
          disabled={disabled || isFull}
          placeholder={isFull ? t("texts.limit", { max: option.maxEntries }) : (option.placeholder ?? t("texts.add"))}
          onChange={(event) => {
            setError(null);
            setPending(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => commit(pending)}
        />
      </div>

      {error ? (
        <p className={styles.error}>{error}</p>
      ) : (
        option.description && <p className={styles.hint}>{t("texts.hint", { description: option.description })}</p>
      )}
    </div>
  );
}
