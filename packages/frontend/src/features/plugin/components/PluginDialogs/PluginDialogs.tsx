"use client";

import { useMemo } from "react";
import { useDataTypes } from "@/features/data-type";
// The leaf, not the barrel: the barrel pulls the table editor, which imports this feature back (import cycle).
import { useResources } from "@/features/database/hooks";
import { useExternalTools } from "@/features/external-tool";
import { useCronJobs } from "@/features/function";
import { useServices } from "@/features/service";
import { dataTypesUsingPluginStyles } from "../../contributions";
import { enabledDependentsOf } from "../../dependents";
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
  const { data: services = [] } = useServices(projectId);
  const { data: cronJobs = [] } = useCronJobs(projectId);
  const { data: tools = [] } = useExternalTools(projectId);
  const { data: databaseRows = [] } = useResources(projectId, "databases");
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { save, isPendingFor } = actions;

  const scopeServices = useMemo(
    () =>
      services.map((service) => ({ id: service.id, name: service.name, baseUrl: service.baseUrl })),
    [services],
  );

  const scopeCronJobs = useMemo(() => cronJobs.map((cronJob) => ({ id: cronJob.id, name: cronJob.name })), [cronJobs]);

  const scopeDatabases = useMemo(() => databaseRows.map((row) => ({ id: row.id, name: row.name, kind: row.kind })), [databaseRows]);

  const scopeTools = useMemo(() => tools.map((tool) => ({ id: tool.id, name: tool.name })), [tools]);

  const drawerPlugin = catalog.find((plugin) => plugin.manifest.id === drawerId);
  const removalPlugin = catalog.find((plugin) => plugin.manifest.id === removalId);

  return (
    <>
      {drawerPlugin && (
        <PluginDrawer
          key={drawerPlugin.manifest.id}
          plugin={drawerPlugin}
          services={scopeServices}
          cronJobs={scopeCronJobs}
          tools={scopeTools}
          databases={scopeDatabases}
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
          onConfirm={async (choice) => {
            const ok = await save(
              removalPlugin.manifest.id,
              { enabled: false, ...choice },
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
