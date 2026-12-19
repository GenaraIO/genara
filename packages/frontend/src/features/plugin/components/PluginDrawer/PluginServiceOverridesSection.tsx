"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Select } from "@/components/ui";
import PluginOptionField from "../PluginOptionField/PluginOptionField";
import type { ScopeService } from "../PluginServiceScope/PluginServiceScope";
import { manifestOptions } from "../../presentation";
import type { PluginManifest, PluginOptionValue } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginDrawer.module.scss";

interface PluginServiceOverridesSectionProps {
  manifest: PluginManifest;
  services: ScopeService[];
  options: Record<string, PluginOptionValue>;
  serviceOptions: Record<string, Record<string, PluginOptionValue>>;
  disabled?: boolean;
  onChange: (serviceId: string, key: string, value: PluginOptionValue) => void;
  onReset: (serviceId: string) => void;
}

const overrideCount = (override: Record<string, PluginOptionValue> | undefined) =>
  Object.keys(override ?? {}).length;

export default function PluginServiceOverridesSection({
  manifest,
  services,
  options,
  serviceOptions,
  disabled = false,
  onChange,
  onReset,
}: PluginServiceOverridesSectionProps) {
  const t = useT("plugin");
  const fields = manifestOptions(manifest);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  if (fields.length === 0 || services.length === 0) return null;

  const current = services.some((service) => service.id === serviceId)
    ? serviceId
    : services[0]!.id;
  const override = serviceOptions[current] ?? {};
  const label = (service: ScopeService) => {
    const count = overrideCount(serviceOptions[service.id]);
    return count > 0 ? t("overrides.changed", { name: service.name, count }) : service.name;
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div>
          <p className={styles.sectionTitle}>{t("overrides.title")}</p>
          <p className={styles.sectionSubtitle}>{t("overrides.subtitle")}</p>
        </div>
        <button
          type="button"
          className={styles.linkButton}
          disabled={disabled || overrideCount(override) === 0}
          onClick={() => onReset(current)}>
          <RotateCcw size={13} />
          {t("overrides.reset")}
        </button>
      </div>

      <Select.Root label={t("overrides.service")}>
        <Select.Input
          ariaLabel={t("overrides.service")}
          value={current}
          onValueChange={setServiceId}
          options={services.map((service) => ({ label: label(service), value: service.id }))}>
          <Select.Options />
        </Select.Input>
      </Select.Root>

      <div className={styles.optionGrid}>
        {fields.map((option) => (
          <PluginOptionField
            key={`${current}:${option.key}`}
            option={option}
            value={option.key in override ? override[option.key] : options[option.key]}
            disabled={disabled}
            onChange={(value) => onChange(current, option.key, value)}
          />
        ))}
      </div>
    </section>
  );
}
