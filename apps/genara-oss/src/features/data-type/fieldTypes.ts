"use client";

import { useMemo } from "react";
import type { SelectOption } from "@/components/ui";
import { usePredefinedTypes } from "@/features/predefined-data-type";
import { usePluginDataTypes } from "@/features/plugin";
import { useT } from "@/i18n";
import { useDataTypes } from "./hooks";

/** Every type a field can have: ours, the plugins', and the project's other data types. */
export function useFieldTypeOptions(projectId: string, excludeDataTypeId?: string) {
  const t = useT("dataType");
  const { fieldTypeOptions } = usePredefinedTypes();
  const { data: allDataTypes = [] } = useDataTypes(projectId);
  const contributedTypes = usePluginDataTypes(projectId);

  const pluginTypeOptions = useMemo<SelectOption[]>(
    () =>
      contributedTypes.map((type) => ({
        value: type.id.toLowerCase(),
        label: type.label,
        hint: type.pluginName,
        group: t("group.plugins"),
      })),
    [contributedTypes, t],
  );

  // Sent along: the backend cannot tell a plugin's MONEY from one of ours by name.
  const pluginTypeOwners = useMemo(
    () => new Map(contributedTypes.map((type) => [type.id.toLowerCase(), type.pluginId])),
    [contributedTypes],
  );

  // Ours plus plugin types; only the client sees both, so the field tells project-service which.
  const vocabularyValues = useMemo(
    () =>
      new Set([
        ...fieldTypeOptions.map((option) => option.value),
        ...pluginTypeOptions.map((option) => option.value),
      ]),
    [fieldTypeOptions, pluginTypeOptions],
  );

  const typeOptions = useMemo<SelectOption[]>(() => {
    const predefined = fieldTypeOptions.map((o) => ({
      value: o.value,
      label: o.label,
      group: t("group.predefined"),
    }));

    const references = allDataTypes
      .filter((dt) => dt.id !== excludeDataTypeId)
      .map((dt) => ({
        value: dt.name,
        label: dt.name,
        hint: t("fields", { count: dt.fields.length }),
        group: t("group.yours"),
      }));

    return [...predefined, ...pluginTypeOptions, ...references];
  }, [fieldTypeOptions, pluginTypeOptions, allDataTypes, excludeDataTypeId, t]);

  return { typeOptions, vocabularyValues, pluginTypeOwners };
}
