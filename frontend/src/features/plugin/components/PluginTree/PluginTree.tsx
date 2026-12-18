"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { isInstalled } from "../../presentation";
import { buildPluginTree, filterPluginTree, flattenPluginTree } from "../../tree";
import type { Plugin } from "../../types";
import PluginCard from "../PluginCard/PluginCard";
import { useT } from "@/i18n";
import styles from "./PluginTree.module.scss";

interface PluginTreeProps {
  catalog: Plugin[];
  include: (plugin: Plugin) => boolean;
  totalServices: number;
  isPendingFor: (pluginId: string) => boolean;
  onInstall: (plugin: Plugin) => void;
  onConfigure: (pluginId: string) => void;
  onRemove: (pluginId: string) => void;
  empty?: ReactNode;
}

const COLLAPSED_KEY = "genara.plugins.collapsed";

export default function PluginTree({
  catalog,
  include,
  totalServices,
  isPendingFor,
  onInstall,
  onConfigure,
  onRemove,
  empty,
}: PluginTreeProps) {
  const t = useT("plugin");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [restored, setRestored] = useState(false);

  // Read after mount: reading localStorage during render causes a hydration mismatch.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSED_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (Array.isArray(parsed)) setCollapsed(parsed.filter((id) => typeof id === "string"));
    } catch {
      // Blocked or corrupt store: start expanded.
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored) return;
    try {
      window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
    } catch {
      // Private mode or full quota: the collapse state just does not survive reloads.
    }
  }, [collapsed, restored]);

  const toggleCollapsed = (pluginId: string) =>
    setCollapsed((current) =>
      current.includes(pluginId)
        ? current.filter((id) => id !== pluginId)
        : [...current, pluginId],
    );

  const rows = useMemo(
    () =>
      flattenPluginTree(filterPluginTree(buildPluginTree(catalog), include), (pluginId) =>
        collapsed.includes(pluginId),
      ),
    [catalog, include, collapsed],
  );

  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className={styles.tree}>
      {rows.map(({ node, depth, hiddenCount }) => {
        const { plugin, unmetDependencies } = node;
        const label = plugin.manifest.displayName ?? plugin.manifest.id;
        const isCollapsed = hiddenCount > 0;
        return (
          <div
            key={plugin.manifest.id}
            className={styles.row}
            style={{ "--depth": depth } as CSSProperties}>
            {depth > 0 && <span className={styles.branch} aria-hidden="true" />}
            {node.children.length > 0 ? (
              <button
                type="button"
                className={styles.disclosure}
                aria-expanded={!isCollapsed}
                onClick={() => toggleCollapsed(plugin.manifest.id)}
                title={
                  isCollapsed
                    ? t("tree.show", { count: hiddenCount, name: label })
                    : t("tree.hide", { name: label })
                }>
                {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <span className={styles.disclosureCount}>
                  {isCollapsed ? hiddenCount : node.children.length}
                </span>
              </button>
            ) : (
              <span className={styles.disclosureSpacer} aria-hidden="true" />
            )}
            <div className={styles.rowCard}>
              <PluginCard
                plugin={plugin}
                isInstalled={isInstalled(plugin)}
                totalServices={totalServices}
                isBusy={isPendingFor(plugin.manifest.id)}
                onInstall={() => onInstall(plugin)}
                onOpenSetup={() => onConfigure(plugin.manifest.id)}
                onConfigure={() => onConfigure(plugin.manifest.id)}
                onRemove={() => onRemove(plugin.manifest.id)}
              />
              {unmetDependencies.length > 0 && (
                <p className={isInstalled(plugin) ? styles.unmet : styles.requires} role="status">
                  {isInstalled(plugin)
                    ? t("tree.needs", { deps: unmetDependencies.join(", ") })
                    : t("tree.installFirst", { deps: unmetDependencies.join(", ") })}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
