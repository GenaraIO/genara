"use client";

import PluginRuleRow from "../PluginRuleRow/PluginRuleRow";
import PluginBulkActions from "../PluginBulkActions/PluginBulkActions";
import { activeRuleCount, manifestRules } from "../../presentation";
import type { PluginManifest, RuleSeverity } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginDrawer.module.scss";

interface PluginRulesSectionProps {
  manifest: PluginManifest;
  rules: Record<string, RuleSeverity>;
  storedRules: Record<string, RuleSeverity>;
  disabled?: boolean;
  onChange: (ruleId: string, severity: RuleSeverity) => void;
  onEnableAll: () => void;
  onDisableAll: () => void;
  onReset: () => void;
}

export default function PluginRulesSection({
  manifest,
  rules,
  storedRules,
  disabled = false,
  onChange,
  onEnableAll,
  onDisableAll,
  onReset,
}: PluginRulesSectionProps) {
  const t = useT("plugin");
  const catalogRules = manifestRules(manifest);
  if (catalogRules.length === 0) return null;

  const active = activeRuleCount(rules);
  const canReset = catalogRules.some((rule) => rules[rule.id] !== storedRules[rule.id]);

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.sectionTitle}>{t("rules.title")}</p>
          <p className={styles.sectionSubtitle}>
            {t("rules.active", { active, total: catalogRules.length })}
          </p>
        </div>
      </div>

      <PluginBulkActions
        disabled={disabled}
        canReset={canReset}
        onEnableAll={onEnableAll}
        onDisableAll={onDisableAll}
        onReset={onReset}
      />

      <div className={styles.rules}>
        {catalogRules.map((rule) => (
          <PluginRuleRow
            key={rule.id}
            rule={rule}
            severity={rules[rule.id] ?? rule.default}
            disabled={disabled}
            onChange={(severity) => onChange(rule.id, severity)}
          />
        ))}
      </div>
    </section>
  );
}
