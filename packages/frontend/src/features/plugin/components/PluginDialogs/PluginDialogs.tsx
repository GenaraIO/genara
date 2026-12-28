"use client";

import { useDataTypes } from "@/features/data-type";
import { dataTypesUsingPluginStyles } from "../../contributions";
import { enabledDependentsOf } from "../../dependents";
import { useListedElements } from "../../listedElements";
import { isInstalled } from "../../presentation";
import type { Plugin } from "../../types";
import PluginDrawer from "../PluginDrawer/PluginDrawer";
import RemovePluginModal from "../RemovePluginModal/RemovePluginModal";
import type { PluginSave } from "./usePluginSave";
import { useT } from "@/i18n";

interface PluginDialogsProps {
  projectId: string;
  catalog: Plugin[];
  drawerId: string | null;
  removalId: string | null;
  onCloseDrawer: () => void;
  onCloseRemoval: () => void;
  onRequestRemoval: (pluginId: string) => void;
  actions: PluginSave;
}

export default function PluginDialogs({
  projectId,
  catalog,
  drawerId,
  removalId,
  onCloseDrawer,
  onCloseRemoval,
  onRequestRemoval,
  actions,
}: PluginDialogsProps) {
  const t = useT("plugin");
  const elements = useListedElements(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { save, remove, isPendingFor } = actions;

  const drawerPlugin = catalog.find((plugin) => plugin.manifest.id === drawerId);
  const removalPlugin = catalog.find((plugin) => plugin.manifest.id === removalId);

  return (
    <>
      {drawerPlugin && (
        <PluginDrawer
          key={drawerPlugin.manifest.id}
          plugin={drawerPlugin}
          catalog={catalog}
          elements={elements}
          isInstalled={isInstalled(drawerPlugin)}
          isSaving={isPendingFor(drawerPlugin.manifest.id)}
          onClose={onCloseDrawer}
          onSubmit={async (patch) => {
            const installed = isInstalled(drawerPlugin);
            const ok = await save(
              drawerPlugin.manifest.id,
              patch,
              installed
                ? t("dialogs.saved", { name: drawerPlugin.manifest.displayName ?? drawerPlugin.manifest.id })
                : t("detail.installed", { name: drawerPlugin.manifest.displayName ?? drawerPlugin.manifest.id }),
            );
            if (ok) onCloseDrawer();
          }}
          onRemove={() => onRequestRemoval(drawerPlugin.manifest.id)}
        />
      )}

      {removalPlugin && (
        <RemovePluginModal
          plugin={removalPlugin}
          affectedDataTypes={dataTypesUsingPluginStyles(removalPlugin.manifest, dataTypes)}
          dependents={enabledDependentsOf(catalog, removalPlugin.manifest.id)}
          isRemoving={isPendingFor(removalPlugin.manifest.id)}
          onCancel={onCloseRemoval}
          onConfirm={async (keep) => {
            const ok = await remove(
              removalPlugin.manifest.id,
              keep,
              t("dialogs.removed", { name: removalPlugin.manifest.displayName ?? removalPlugin.manifest.id }),
            );
            if (ok) {
              onCloseRemoval();
              onCloseDrawer();
            }
          }}
        />
      )}
    </>
  );
}
