"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui";
import PluginIcon from "../PluginIcon/PluginIcon";
import { canDeselect, type ServiceScopePlugin } from "../../serviceScope";
import type { PluginCatalogStatus } from "../../types";
import { useT } from "@/i18n";
import styles from "./ServicePluginPicker.module.scss";

interface Props {
  plugins: ServiceScopePlugin[];
  /** Explicit list — never the backend's "empty means all". */
  selected: string[];
  // Absent outside a service (the import): then nothing is locked, every tick can be taken back.
  otherServiceIds?: string[];
  status: PluginCatalogStatus;
  disabled?: boolean;
  title?: ReactNode;
  subtitle?: ReactNode;
  // Sits at the right of the header, e.g. a link to the catalog.
  action?: ReactNode;
  onChange: (pluginIds: string[]) => void;
}

export default function ServicePluginPicker({
  plugins,
  selected,
  otherServiceIds,
  status,
  disabled = false,
  title,
  subtitle,
  action,
  onChange,
}: Props) {
  const t = useT("plugin");
  const header = (
    <div className={styles.header}>
      <div className={styles.heading}>
        <p className={styles.title}>{title ?? t("picker.title")}</p>
        <p className={styles.subtitle}>{subtitle ?? t("picker.subtitle")}</p>
      </div>
      {action}
    </div>
  );

  if (status !== "ready" || plugins.length === 0) {
    const message =
      status === "loading" ? t("picker.loading") : status === "unavailable" ? t("picker.unavailable") : t("picker.none");
    return (
      <section className={styles.section}>
        {header}
        <p className={styles.empty}>{message}</p>
      </section>
    );
  }

  const toggle = (pluginId: string) =>
    onChange(
      selected.includes(pluginId)
        ? selected.filter((id) => id !== pluginId)
        : plugins.filter((p) => p.id === pluginId || selected.includes(p.id)).map((p) => p.id),
    );

  return (
    <section className={styles.section}>
      {header}
      <div className={styles.grid}>
        {plugins.map((plugin) => {
          const isChecked = selected.includes(plugin.id);
          const locked = otherServiceIds !== undefined && isChecked && !canDeselect(plugin, otherServiceIds);
          const description = locked ? t("picker.locked") : plugin.description;
          return (
            <Checkbox key={plugin.id} className={`${styles.card} ${isChecked ? styles.cardActive : ""}`}>
              <PluginIcon pluginId={plugin.id} size={20} box={40} tinted icons={plugin.icons} />
              <span className={styles.text}>
                <span className={styles.name} title={plugin.name}>
                  {plugin.name}
                </span>
                <span className={styles.description} title={description}>
                  {description}
                </span>
              </span>
              <Checkbox.Input
                checked={isChecked}
                disabled={disabled || locked}
                onChange={() => toggle(plugin.id)}
              />
              <Checkbox.Indicator className={styles.box} />
            </Checkbox>
          );
        })}
      </div>
    </section>
  );
}
