"use client";

import { useMemo, useState } from "react";
import {
  draftFrom,
  draftPatch,
  hasDraftChanges,
  manifestRules,
  sameOptionValue,
} from "../../presentation";
import type { ListedType } from "../../elements";
import type { Plugin, PluginDraft, PluginElement, PluginOptionValue, RuleSeverity } from "../../types";

/** `base`: what the plugin works on without a change, the stored elements or what a new installation gets. */
export function usePluginDraft(plugin: Plugin, base: PluginElement[]) {
  const [draft, setDraft] = useState<PluginDraft>(() => draftFrom(plugin));
  const elements = draft.elements ?? base;

  const isDirty = useMemo(
    () => hasDraftChanges(draft, plugin.installation, base),
    [draft, plugin.installation, base],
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

  const setElementIds = (type: ListedType, ids: string[]) =>
    setDraft((current) => ({
      ...current,
      elements: [...(current.elements ?? base).filter((element) => element.type !== type), ...ids.map((id): PluginElement => ({ type, id }))],
    }));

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
    setDraft((current) => ({ ...current, rules: draftFrom(plugin).rules }));

  const resetOptions = () =>
    setDraft((current) => ({ ...current, options: draftFrom(plugin).options }));

  return {
    draft,
    elements,
    isDirty,
    patch: () => draftPatch(draft, plugin.installation, base),
    setOption,
    setRule,
    setElementIds,
    setServiceOption,
    resetService,
    enableAllRules,
    disableAllRules,
    resetRules,
    resetOptions,
  };
}
