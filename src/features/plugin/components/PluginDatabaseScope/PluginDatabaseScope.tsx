"use client";

import { Checkbox } from "@/components/ui";
import { toggleJob } from "../../presentation";
import { useT } from "@/i18n";
import styles from "../PluginServiceScope/PluginServiceScope.module.scss";

export type ScopeDatabase = {
  id: string;
  name: string;
  kind?: string;
};

interface PluginDatabaseScopeProps {
  databases: ScopeDatabase[];
  selected: string[];
  disabled?: boolean;
  onChange: (databaseIds: string[]) => void;
}

export default function PluginDatabaseScope({ databases, selected, disabled = false, onChange }: PluginDatabaseScopeProps) {
  const t = useT("plugin");
  const allIds = databases.map((database) => database.id);

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <p className={styles.title}>{t("databaseScope.title")}</p>
        <p className={styles.subtitle}>{t("databaseScope.hint")}</p>
      </div>

      {databases.length === 0 ? (
        <p className={styles.empty}>{t("databaseScope.noDatabases")}</p>
      ) : (
        <div className={styles.list}>
          {databases.map((database) => {
            const isChecked = selected.includes(database.id);
            return (
              <label key={database.id} className={`${styles.row} ${isChecked ? styles.rowActive : ""}`}>
                <Checkbox className={styles.checkbox}>
                  <Checkbox.Input checked={isChecked} disabled={disabled} onChange={() => onChange(toggleJob(selected, database.id, allIds))} />
                  <Checkbox.Indicator />
                  <Checkbox.Label>{database.name}</Checkbox.Label>
                </Checkbox>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}
