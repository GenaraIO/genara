"use client";

import { useCallback, useMemo, useState } from "react";
import { Puzzle } from "lucide-react";
import { useServices } from "@/features/service";
import { LoadingScreen } from "@/components/ui";
import { PageHeader } from "@/components/layout";
import { apiErrorMessage } from "@/utils/apiError";
import { usePlugins } from "../../hooks";
import { buildPluginFilters, isInstalled, matchesPluginFilter } from "../../presentation";
import type { Plugin, PluginCategory } from "../../types";
import PluginDialogs from "../PluginDialogs/PluginDialogs";
import { usePluginSave } from "../PluginDialogs/usePluginSave";
import PluginFilterTabs from "../PluginFilterTabs/PluginFilterTabs";
import PluginTree from "../PluginTree/PluginTree";
import { useT } from "@/i18n";
import styles from "./PluginCatalog.module.scss";

interface PluginCatalogProps {
  projectId: string;
  title: string;
  describe: (installed: number, total: number) => string;
  /** Only these categories; every plugin when absent. */
  categories?: readonly PluginCategory[];
}

export default function PluginCatalog({ projectId, title, describe, categories }: PluginCatalogProps) {
  const t = useT("plugin");
  const { data: catalog = [], isLoading, error } = usePlugins(projectId);
  const plugins = useMemo(
    () =>
      categories
        ? catalog.filter((plugin) => plugin.manifest.category && categories.includes(plugin.manifest.category))
        : catalog,
    [catalog, categories],
  );
  const { data: services = [] } = useServices(projectId);
  const actions = usePluginSave(projectId, catalog);

  const [filter, setFilter] = useState("all");
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [removalId, setRemovalId] = useState<string | null>(null);

  const installedCount = plugins.filter(isInstalled).length;
  const filters = useMemo(
    () => buildPluginFilters(plugins, installedCount),
    [plugins, installedCount],
  );
  const include = useCallback(
    (plugin: Plugin) => plugins.includes(plugin) && matchesPluginFilter(plugin, filter),
    [plugins, filter],
  );

  return (
    <div className={styles.container}>
      <PageHeader title={title} subtitle={describe(installedCount, plugins.length)} />

      {isLoading ? (
        <LoadingScreen message={t("catalog.loading")} />
      ) : error ? (
        <p className={styles.error}>{apiErrorMessage(error)}</p>
      ) : plugins.length === 0 ? (
        <div className={styles.empty}>
          <Puzzle size={20} />
          <p>{t("catalog.empty")}</p>
        </div>
      ) : (
        <div className={styles.body}>
          <PluginFilterTabs filters={filters} active={filter} onChange={setFilter} />
          <PluginTree
            catalog={catalog}
            include={include}
            totalServices={services.length}
            isPendingFor={actions.isPendingFor}
            onInstall={(plugin) =>
              actions.save(
                plugin.manifest.id,
                { enabled: true },
                t("detail.installed", { name: plugin.manifest.displayName ?? plugin.manifest.id }),
              )
            }
            onConfigure={setDrawerId}
            onRemove={setRemovalId}
          />
        </div>
      )}

      <PluginDialogs
        projectId={projectId}
        catalog={catalog}
        drawerId={drawerId}
        removalId={removalId}
        onCloseDrawer={() => setDrawerId(null)}
        onCloseRemoval={() => setRemovalId(null)}
        onRequestRemoval={setRemovalId}
        actions={actions}
      />
    </div>
  );
}
