"use client";

import { Checkbox } from "@/components/ui";
import { toggleJob } from "../../presentation";
import type { JobRuntimeContribution } from "../../types";
import { useT } from "@/i18n";
import styles from "../PluginServiceScope/PluginServiceScope.module.scss";

export type ScopeCronJob = {
  id: string;
  name: string;
};

interface PluginCronJobScopeProps {
  runtime: JobRuntimeContribution;
  cronJobs: ScopeCronJob[];
  /** Explicit list of job ids; empty stays empty and is sent as such. */
  selected: string[];
  disabled?: boolean;
  onChange: (cronJobIds: string[]) => void;
}

export default function PluginCronJobScope({
  runtime,
  cronJobs,
  selected,
  disabled = false,
  onChange,
}: PluginCronJobScopeProps) {
  const t = useT("plugin");
  const allIds = cronJobs.map((cronJob) => cronJob.id);

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <p className={styles.title}>{t("cronJobScope.title", { name: runtime.name })}</p>
        <p className={styles.subtitle}>{runtime.description}</p>
        <p className={styles.subtitle}>
          {runtime.default ? t("cronJobScope.defaultHint") : t("cronJobScope.noDefaultHint")}
        </p>
      </div>

      {cronJobs.length === 0 ? (
        <p className={styles.empty}>{t("cronJobScope.noCronJobs")}</p>
      ) : (
        <div className={styles.list}>
          {cronJobs.map((cronJob) => {
            const isChecked = selected.includes(cronJob.id);
            return (
              <label
                key={cronJob.id}
                className={`${styles.row} ${isChecked ? styles.rowActive : ""}`}>
                <Checkbox className={styles.checkbox}>
                  <Checkbox.Input
                    checked={isChecked}
                    disabled={disabled}
                    onChange={() => onChange(toggleJob(selected, cronJob.id, allIds))}
                  />
                  <Checkbox.Indicator />
                  <Checkbox.Label>{cronJob.name}</Checkbox.Label>
                </Checkbox>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}
