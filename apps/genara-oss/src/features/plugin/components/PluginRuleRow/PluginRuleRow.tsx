"use client";

import { Checkbox } from "@/components/ui";
import { isHttpUrl } from "../../presentation";
import type { PluginRule, RuleSeverity } from "../../types";
import { useT, type MessageKey } from "@/i18n";
import styles from "./PluginRuleRow.module.scss";

const ACTIVE_SEVERITIES: { value: Exclude<RuleSeverity, "off">; label: MessageKey<"plugin"> }[] = [
  { value: "warn", label: "rule.warn" },
  { value: "error", label: "rule.error" },
];

interface PluginRuleRowProps {
  rule: PluginRule;
  severity: RuleSeverity;
  disabled?: boolean;
  onChange: (severity: RuleSeverity) => void;
}

export default function PluginRuleRow({
  rule,
  severity,
  disabled = false,
  onChange,
}: PluginRuleRowProps) {
  const t = useT("plugin");
  const isEnabled = severity !== "off";

  // Checking restores the manifest default, or "error" for rules shipped disabled.
  const toggle = (checked: boolean) =>
    onChange(checked ? (rule.default === "off" ? "error" : rule.default) : "off");

  return (
    <div className={`${styles.row} ${isEnabled ? styles.rowActive : ""}`}>
      <div className={styles.main}>
        <Checkbox className={styles.checkbox}>
          <Checkbox.Input
            checked={isEnabled}
            disabled={disabled}
            onChange={(event) => toggle(event.target.checked)}
          />
          <Checkbox.Indicator />
          <Checkbox.Label>{rule.label}</Checkbox.Label>
        </Checkbox>
        <span className={styles.ruleId}>{rule.id}</span>
        <p className={styles.description}>{rule.description}</p>
        {rule.docsUrl && isHttpUrl(rule.docsUrl) && (
          <a
            className={styles.docsLink}
            href={rule.docsUrl}
            target="_blank"
            rel="noreferrer noopener">
            {t("rule.docs")}
          </a>
        )}
      </div>

      <div className={styles.severity}>
        {ACTIVE_SEVERITIES.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`${styles.severityButton} ${
              severity === option.value
                ? option.value === "warn"
                  ? styles.activeWarn
                  : styles.activeError
                : ""
            }`}
            disabled={disabled || !isEnabled}
            onClick={() => onChange(option.value)}>
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  );
}
