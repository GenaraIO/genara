"use client";

import { Checkbox } from "@/components/ui";
import { toggleJob } from "../../presentation";
import type { ExternalToolContribution } from "../../types";
import { useT } from "@/i18n";
import styles from "../PluginServiceScope/PluginServiceScope.module.scss";

export type ScopeTool = {
  id: string;
  name: string;
};

interface PluginToolScopeProps {
  contribution: ExternalToolContribution;
  tools: ScopeTool[];
  selected: string[];
  disabled?: boolean;
  onChange: (toolIds: string[]) => void;
}

export default function PluginToolScope({ contribution, tools, selected, disabled = false, onChange }: PluginToolScopeProps) {
  const t = useT("plugin");
  const allIds = tools.map((tool) => tool.id);

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <p className={styles.title}>{t("toolScope.title", { name: contribution.name })}</p>
        <p className={styles.subtitle}>{contribution.description}</p>
        <p className={styles.subtitle}>{t("toolScope.hint")}</p>
      </div>

      {tools.length === 0 ? (
        <p className={styles.empty}>{t("toolScope.noTools")}</p>
      ) : (
        <div className={styles.list}>
          {tools.map((tool) => {
            const isChecked = selected.includes(tool.id);
            return (
              <label key={tool.id} className={`${styles.row} ${isChecked ? styles.rowActive : ""}`}>
                <Checkbox className={styles.checkbox}>
                  <Checkbox.Input checked={isChecked} disabled={disabled} onChange={() => onChange(toggleJob(selected, tool.id, allIds))} />
                  <Checkbox.Indicator />
                  <Checkbox.Label>{tool.name}</Checkbox.Label>
                </Checkbox>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}
