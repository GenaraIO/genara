"use client";

import { Checkbox } from "@/components/ui";
import PluginBulkActions from "../PluginBulkActions/PluginBulkActions";
import { useT } from "@/i18n";
import styles from "./PluginServiceScope.module.scss";

export type ScopeService = {
  id: string;
  name: string;
  baseUrl?: string | null;
};

interface PluginServiceScopeProps {
  services: ScopeService[];
  /** Explicit list of selected service ids — never the backend's "empty means all". */
  selected: string[];
  storedSelection: string[];
  disabled?: boolean;
  onChange: (serviceIds: string[]) => void;
}

export default function PluginServiceScope({
  services,
  selected,
  storedSelection,
  disabled = false,
  onChange,
}: PluginServiceScopeProps) {
  const t = useT("plugin");
  if (services.length === 0) {
    return (
      <section className={styles.section}>
        <p className={styles.title}>{t("scope.title")}</p>
        <p className={styles.empty}>{t("scope.noServices")}</p>
      </section>
    );
  }

  const allIds = services.map((service) => service.id);
  const isAll = selected.length === services.length;
  const isNone = selected.length === 0;

  const toggle = (serviceId: string) =>
    onChange(
      selected.includes(serviceId)
        ? selected.filter((id) => id !== serviceId)
        : allIds.filter((id) => id === serviceId || selected.includes(id)),
    );

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <p className={styles.title}>{t("scope.title")}</p>
        <p className={styles.subtitle}>{t("scope.subtitle")}</p>
      </div>

      <PluginBulkActions
        disabled={disabled}
        canReset={!sameIds(selected, storedSelection)}
        onEnableAll={() => onChange(allIds)}
        onDisableAll={() => onChange([])}
        onReset={() => onChange([...storedSelection])}
      />

      <div className={styles.list}>
        <label className={`${styles.row} ${styles.allRow} ${isAll ? styles.rowActive : ""}`}>
          <Checkbox className={styles.checkbox}>
            <Checkbox.Input
              checked={isAll}
              // Half the services selected is neither on nor off.
              ref={(input) => {
                if (input) input.indeterminate = !isAll && !isNone;
              }}
              disabled={disabled}
              onChange={(event) => onChange(event.target.checked ? allIds : [])}
            />
            <Checkbox.Indicator />
            <Checkbox.Label>{t("scope.allServices")}</Checkbox.Label>
          </Checkbox>
          <span className={styles.meta}>
            {t("scope.count", { selected: selected.length, total: services.length })}
          </span>
        </label>

        {services.map((service) => {
          const isChecked = selected.includes(service.id);
          return (
            <label
              key={service.id}
              className={`${styles.row} ${isChecked ? styles.rowActive : ""}`}>
              <Checkbox className={styles.checkbox}>
                <Checkbox.Input
                  checked={isChecked}
                  disabled={disabled}
                  onChange={() => toggle(service.id)}
                />
                <Checkbox.Indicator />
                <Checkbox.Label>{service.name}</Checkbox.Label>
              </Checkbox>
              {service.baseUrl && <code className={styles.meta}>{service.baseUrl}</code>}
            </label>
          );
        })}
      </div>

      {isNone && (
        <p className={styles.warning}>
          {t("scope.none")}
        </p>
      )}
    </section>
  );
}

function sameIds(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const sortedRight = [...right].sort();
  return [...left].sort().every((id, index) => id === sortedRight[index]);
}
