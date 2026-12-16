"use client";

import { useMemo, useState } from "react";
import {
  draftFrom,
  draftPatch,
  hasDraftChanges,
  manifestRules,
  sameOptionValue,
} from "../../presentation";
import type { Plugin, PluginDraft, PluginOptionValue, RuleSeverity } from "../../types";

export function usePluginDraft(plugin: Plugin, allServiceIds: string[]) {
  const [draft, setDraft] = useState<PluginDraft>(() => draftFrom(plugin, allServiceIds));

  const isDirty = useMemo(
    () => hasDraftChanges(draft, plugin.installation, allServiceIds),
    [draft, plugin.installation, allServiceIds],
  );

  const setOption = (key: string, value: PluginOptionValue) =>
    setDraft((current) => ({ ...current, options: { ...current.options, [key]: value } }));

  const setRule = (ruleId: string, severity: RuleSeverity) =>
    setDraft((current) => ({ ...current, rules: { ...current.rules, [ruleId]: severity } }));

  // A value equal to the project-wide one is no override: dropping it keeps the service following future changes.
  const setServiceOption = (serviceId: string, key: string, value: PluginOptionValue) =>
    setDraft((current) => {
      const { [key]: _previous, ...rest } = current.serviceOptions[serviceId] ?? {};
      const override = sameOptionValue(value, current.options[key])
        ? rest
        : { ...rest, [key]: value };
      return { ...current, serviceOptions: { ...current.serviceOptions, [serviceId]: override } };
    });

  const resetService = (serviceId: string) =>
    setDraft((current) => ({
      ...current,
      serviceOptions: { ...current.serviceOptions, [serviceId]: {} },
    }));

  const setServiceIds = (serviceIds: string[]) =>
    setDraft((current) => ({ ...current, serviceIds }));

  const setCronJobIds = (cronJobIds: string[]) => setDraft((current) => ({ ...current, cronJobIds }));

  const setToolIds = (toolIds: string[]) => setDraft((current) => ({ ...current, toolIds }));

  const setDatabaseIds = (databaseIds: string[]) => setDraft((current) => ({ ...current, databaseIds }));

  // Enabling falls back to "error" for rules the manifest ships disabled.
  const enableAllRules = () =>
    setDraft((current) => ({
      ...current,
      rules: Object.fromEntries(
        manifestRules(plugin.manifest).map((rule) => [
          rule.id,
          rule.default === "off" ? "error" : rule.default,
        ]),
      ),
    }));

  const disableAllRules = () =>
    setDraft((current) => ({
      ...current,
      rules: Object.fromEntries(
        Object.keys(current.rules).map((id) => [id, "off" as RuleSeverity]),
      ),
    }));

  // Reset discards unsaved section edits; it does not jump to the manifest defaults.
  const resetRules = () =>
    setDraft((current) => ({ ...current, rules: draftFrom(plugin, allServiceIds).rules }));

  const resetOptions = () =>
    setDraft((current) => ({ ...current, options: draftFrom(plugin, allServiceIds).options }));

  return {
    draft,
    isDirty,
    patch: () => draftPatch(draft, plugin.installation, allServiceIds),
    setOption,
    setRule,
    setServiceIds,
    setCronJobIds,
    setToolIds,
    setDatabaseIds,
    setServiceOption,
    resetService,
    enableAllRules,
    disableAllRules,
    resetRules,
    resetOptions,
  };
}
