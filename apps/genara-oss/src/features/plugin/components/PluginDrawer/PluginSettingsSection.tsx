"use client";

import { RotateCcw } from "lucide-react";
import PluginOptionField from "../PluginOptionField/PluginOptionField";
import { manifestOptions, sameOptionValue } from "../../presentation";
import type { PluginManifest, PluginOptionValue } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginDrawer.module.scss";

interface PluginSettingsSectionProps {
  manifest: PluginManifest;
  options: Record<string, PluginOptionValue>;
  // The stored values of an installed plugin; a change against them shows an option's change warning.
  saved?: Record<string, PluginOptionValue>;
  canReset: boolean;
  disabled?: boolean;
  onChange: (key: string, value: PluginOptionValue) => void;
  onReset: () => void;
}

export default function PluginSettingsSection({
  manifest,
  options,
  saved,
  canReset,
  disabled = false,
  onChange,
  onReset,
}: PluginSettingsSectionProps) {
  const t = useT("plugin");
  const fields = manifestOptions(manifest);
  if (fields.length === 0) return null;

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.sectionTitle}>{t("settings.title")}</p>
          <p className={styles.sectionSubtitle}>{t("settings.subtitle", { count: fields.length })}</p>
        </div>
        <button
          type="button"
          className={styles.linkButton}
          disabled={disabled || !canReset}
          onClick={onReset}>
          <RotateCcw size={13} />
          {t("settings.reset")}
        </button>
      </div>

      <div className={styles.optionGrid}>
        {fields.map((option) => (
          <PluginOptionField
            key={option.key}
            option={option}
            value={options[option.key]}
            changed={
              saved !== undefined && !sameOptionValue(options[option.key] ?? option.default, saved[option.key] ?? option.default)
            }
            disabled={disabled}
            onChange={(value) => onChange(option.key, value)}
          />
        ))}
      </div>
    </section>
  );
}
