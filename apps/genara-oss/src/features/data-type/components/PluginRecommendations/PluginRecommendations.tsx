"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { usePluginMutations, usePlugins, type Plugin } from "@/features/plugin";
import { useProjectAddress } from "@/features/project";
import { useServices } from "@/features/service";
import { translate } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { ROUTES } from "@/utils/routes";
import {
  buildPluginRecommendations,
  listProjectFrameworks,
  type RecommendedPlugin,
} from "../../pluginRecommendations";
import RecommendationPanel from "./RecommendationPanel";
import type { AddStatus, PluginAdder, PluginLinks } from "./RecommendationParts";

type PluginRecommendationsProps = {
  projectId: string;
  currentStyle?: { style: string; pluginId?: string };
  /** Plugins that own the field types this type uses. */
  fieldTypePlugins?: string[];
  onInstalled?: (pluginId: string) => void;
  className?: string;
};

const NO_PLUGINS: Plugin[] = [];
const NO_SERVICES: { id: string }[] = [];
const NO_PLUGIN_IDS: string[] = [];
const PER_FRAMEWORK = 2;

function usePluginLinks(): PluginLinks | undefined {
  const params = useParams<{ projectSlug?: string }>();
  const projectSlug = params?.projectSlug ?? "";
  const { ref } = useProjectAddress(projectSlug);
  if (!projectSlug) return undefined;
  return { catalog: ROUTES.projectPlugins(ref), plugin: (pluginId) => ROUTES.projectPlugin(ref, pluginId) };
}

// A held plugin reads as not installed, so the row the user clicked stays where it is.
const holdBack = (plugins: Plugin[], statuses: Record<string, AddStatus>): Plugin[] =>
  plugins.map((plugin) =>
    statuses[plugin.manifest.id]
      ? { ...plugin, installation: { ...plugin.installation, enabled: false } }
      : plugin,
  );

function usePluginAdder(projectId: string, catalog: Plugin[], onInstalled?: (pluginId: string) => void) {
  const { update } = usePluginMutations(projectId);
  const [statuses, setStatuses] = useState<Record<string, AddStatus>>({});

  const setStatus = (pluginId: string, status: AddStatus) =>
    setStatuses((current) => {
      const next = { ...current };
      if (status === "idle") delete next[pluginId];
      else next[pluginId] = status;
      return next;
    });

  const add = async (plugin: RecommendedPlugin) => {
    setStatus(plugin.id, "pending");
    try {
      const saved = await update.mutateAsync({ pluginId: plugin.id, data: { enabled: true } });
      setStatus(plugin.id, "added");
      const also = (saved.alsoEnabled ?? []).map(
        (id) => catalog.find((candidate) => candidate.manifest.id === id)?.manifest.displayName ?? id,
      );
      toast.success(
        translate("dataTypePlugins", "toast.added", { name: plugin.name }),
        also.length > 0
          ? { detail: translate("dataTypePlugins", "toast.alsoAdded", { names: also.join(", ") }) }
          : undefined,
      );
      onInstalled?.(plugin.id);
    } catch (e) {
      setStatus(plugin.id, "idle");
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PLUGIN_SAVE_FAILED"));
    }
  };

  const adder: PluginAdder = {
    readStatus: (pluginId) => statuses[pluginId] ?? "idle",
    add: (plugin) => {
      if (statuses[plugin.id]) return;
      void add(plugin);
    },
  };

  return { statuses, adder };
}

/** Plugins that add to data types and fit the project's frameworks, with one-click install. */
export default function PluginRecommendations({
  projectId,
  currentStyle,
  fieldTypePlugins = NO_PLUGIN_IDS,
  onInstalled,
  className = "",
}: PluginRecommendationsProps) {
  const pluginsQuery = usePlugins(projectId);
  const servicesQuery = useServices(projectId);
  const links = usePluginLinks();
  const catalog = pluginsQuery.data ?? NO_PLUGINS;
  const services = servicesQuery.data ?? NO_SERVICES;
  const { statuses, adder } = usePluginAdder(projectId, catalog, onInstalled);

  const frameworks = useMemo(() => listProjectFrameworks(catalog, services), [catalog, services]);
  const perFramework = frameworks.length === 1 ? 4 : PER_FRAMEWORK;
  const style = currentStyle?.style;
  const stylePlugin = currentStyle?.pluginId;

  const groups = useMemo(
    () =>
      buildPluginRecommendations({
        plugins: holdBack(catalog, statuses),
        services,
        currentStyle: style ? { style, pluginId: stylePlugin } : undefined,
        perFramework,
        fieldTypePlugins,
      }),
    [catalog, statuses, services, style, stylePlugin, perFramework, fieldTypePlugins],
  );

  const loading = pluginsQuery.isPending || servicesQuery.isPending;

  return (
    <RecommendationPanel
      groups={groups}
      frameworks={frameworks}
      loading={loading}
      error={pluginsQuery.isError ? apiErrorMessage(pluginsQuery.error) : undefined}
      links={links}
      adder={adder}
      className={className}
    />
  );
}
