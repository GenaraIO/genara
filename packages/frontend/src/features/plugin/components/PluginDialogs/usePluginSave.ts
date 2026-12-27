"use client";

import { toast } from "@/store/toastStore";
import { useT } from "@/i18n";
import { apiErrorMessage } from "@/utils/apiError";
import { usePluginMutations } from "../../hooks";
import type { Plugin, UpdatePluginRequest } from "../../types";

export function usePluginSave(projectId: string, catalog: Plugin[]) {
  const t = useT("plugin");
  const { update, remove: removal } = usePluginMutations(projectId);

  const isPendingFor = (pluginId: string) =>
    (update.isPending && update.variables?.pluginId === pluginId) ||
    (removal.isPending && removal.variables?.pluginId === pluginId);

  const save = async (pluginId: string, data: UpdatePluginRequest, successMessage: string) => {
    try {
      const saved = await update.mutateAsync({ pluginId, data });
      const alsoEnabled = (saved.alsoEnabled ?? []).map(
        (id) => catalog.find((plugin) => plugin.manifest.id === id)?.manifest.displayName ?? id,
      );
      toast.success(
        successMessage,
        alsoEnabled.length > 0
          ? { detail: t("save.also", { names: alsoEnabled.join(", ") }) }
          : undefined,
      );
      return true;
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PLUGIN_SAVE_FAILED"));
      return false;
    }
  };

  const remove = async (pluginId: string, keep: string[], successMessage: string) => {
    try {
      await removal.mutateAsync({ pluginId, keep });
      toast.success(successMessage);
      return true;
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PLUGIN_SAVE_FAILED"));
      return false;
    }
  };

  return { save, remove, isPendingFor };
}

export type PluginSave = ReturnType<typeof usePluginSave>;
