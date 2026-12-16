"use client";

import { useState, type KeyboardEvent } from "react";
import { RotateCcw, X } from "lucide-react";
import { errorText, useT } from "@/i18n";
import type { PathsPluginOption } from "../../types";
import styles from "./PluginPathsInput.module.scss";

interface PluginPathsInputProps {
  option: PathsPluginOption;
  value: string[];
  disabled?: boolean;
  onChange: (value: string[]) => void;
}

export default function PluginPathsInput({
  option,
  value,
  disabled = false,
  onChange,
}: PluginPathsInputProps) {
  const t = useT("plugin");
  const [pending, setPending] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isFull = value.length >= option.maxEntries;
  const isDefault =
    value.length === option.default.length &&
    value.every((entry, index) => entry === option.default[index]);

  const commit = (raw: string) => {
    const entries = raw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);

    if (entries.length === 0) return;

    const invalid = entries.find((entry) => entry.startsWith("/") || entry.includes(".."));
    if (invalid) {
      setError(errorText("ERR_CLIENT_PLUGIN_PATH_INVALID", { value: invalid }));
      return;
    }

    const merged = [...value];
    for (const entry of entries) {
      if (merged.length >= option.maxEntries) break;
      if (!merged.includes(entry)) merged.push(entry);
    }

    setError(
      merged.length === value.length
        ? errorText("ERR_CLIENT_PLUGIN_PATH_DUPLICATE", { value: entries[0] })
        : null,
    );
    setPending("");
    if (merged.length !== value.length) onChange(merged);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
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
              title={t("paths.restore")}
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
              aria-label={t("paths.remove", { entry })}
              onClick={() => {
                setError(null);
                onChange(value.filter((path) => path !== entry));
              }}>
              <X size={11} />
            </button>
          </span>
        ))}

        <input
          className={styles.input}
          value={pending}
          disabled={disabled || isFull}
          placeholder={
            isFull
              ? t("paths.limit", { max: option.maxEntries })
              : (option.placeholder ?? t("paths.add"))
          }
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
        option.description && (
          <p className={styles.hint}>{t("paths.hint", { description: option.description })}</p>
        )
      )}
    </div>
  );
}
