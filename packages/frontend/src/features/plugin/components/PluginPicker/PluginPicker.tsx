"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui";
import PluginIcon from "../PluginIcon/PluginIcon";
import { togglePlugin, type ElementPlugin } from "../../elements";
import type { PluginCatalogStatus } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginPicker.module.scss";

interface Props {
  plugins: ElementPlugin[];
  selected: string[];
  status: PluginCatalogStatus;
  disabled?: boolean;
  title?: ReactNode;
  subtitle?: ReactNode;
  // Shown in place of the cards when there is no plugin to pick.
  emptyText?: string;
  // Sits at the right of the header, e.g. a link to the catalog.
  action?: ReactNode;
  onChange: (pluginIds: string[]) => void;
}

export default function PluginPicker({
  plugins,
  selected,
  status,
  disabled = false,
  title,
  subtitle,
  emptyText,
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
      status === "loading" ? t("picker.loading") : status === "unavailable" ? t("picker.unavailable") : (emptyText ?? t("picker.none"));
    return (
      <section className={styles.section}>
        {header}
        <p className={styles.empty}>{message}</p>
      </section>
    );
  }

  return (
    <section className={styles.section}>
      {header}
      <div className={styles.grid}>
        {plugins.map((plugin) => {
          const isChecked = selected.includes(plugin.id);
          return (
            <Checkbox key={plugin.id} className={`${styles.card} ${isChecked ? styles.cardActive : ""}`}>
              <PluginIcon pluginId={plugin.id} size={20} box={40} tinted icons={plugin.icons} />
              <span className={styles.text}>
                <span className={styles.name} title={plugin.name}>
                  {plugin.name}
                </span>
                <span className={styles.description} title={plugin.description}>
                  {plugin.description}
                </span>
              </span>
              <Checkbox.Input
                checked={isChecked}
                disabled={disabled}
                onChange={() => onChange(togglePlugin(plugins, selected, plugin.id))}
              />
              <Checkbox.Indicator className={styles.box} />
            </Checkbox>
          );
        })}
      </div>
    </section>
  );
}
