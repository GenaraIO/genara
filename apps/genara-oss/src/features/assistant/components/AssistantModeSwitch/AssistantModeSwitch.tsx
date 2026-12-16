"use client";

import { BookOpen, Hand, Zap } from "lucide-react";
import { useT } from "@/i18n";
import { useAssistantConfig } from "../../config";
import type { AssistantMode } from "../../types";
import styles from "./AssistantModeSwitch.module.scss";

const MODES: { value: AssistantMode; icon: React.ReactNode }[] = [
  { value: "read", icon: <BookOpen size={13} /> },
  { value: "manual", icon: <Hand size={13} /> },
  { value: "auto", icon: <Zap size={13} /> },
];

export default function AssistantModeSwitch({ compact = false }: { compact?: boolean }) {
  const t = useT("assistant");
  const mode = useAssistantConfig((state) => state.mode);
  const update = useAssistantConfig((state) => state.update);
  const active = MODES.find((entry) => entry.value === mode) ?? MODES[1];

  return (
    <div className={styles.wrapper}>
      <div
        className={`${styles.group} ${compact ? styles.compact : ""} ${
          mode === "auto" ? styles.autoActive : ""
        }`}
        role="radiogroup"
        aria-label={t("mode.label")}>
        {MODES.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={mode === entry.value}
            title={t(`mode.${entry.value}.hint`)}
            className={`${styles.option} ${mode === entry.value ? styles.selected : ""}`}
            onClick={() => update({ mode: entry.value })}>
            {entry.icon}
            {!compact && t(`mode.${entry.value}`)}
          </button>
        ))}
      </div>
      {!compact && <span className={styles.hint}>{t(`mode.${active.value}.hint`)}</span>}
    </div>
  );
}
