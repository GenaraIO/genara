"use client";

import { isInstalled } from "../../presentation";
import { requiredPlugins } from "../../detail";
import type { Plugin } from "../../types";
import PluginTile from "../PluginTile/PluginTile";
import styles from "./PluginGrid.module.scss";

interface PluginGridProps {
  plugins: Plugin[];
  catalog: Plugin[];
  pluginHref: (pluginId: string) => string;
  isPendingFor: (pluginId: string) => boolean;
  onInstall: (plugin: Plugin) => void;
}

export default function PluginGrid({
  plugins,
  catalog,
  pluginHref,
  isPendingFor,
  onInstall,
}: PluginGridProps) {
  return (
    <div className={styles.grid}>
      {plugins.map((plugin) => (
        <PluginTile
          key={plugin.manifest.id}
          plugin={plugin}
          href={pluginHref(plugin.manifest.id)}
          unmetDependencies={
            isInstalled(plugin)
              ? requiredPlugins(plugin.manifest, catalog)
                  .filter((row) => row.state !== "in-place")
                  .map((row) => row.name)
              : []
          }
          isBusy={isPendingFor(plugin.manifest.id)}
          onInstall={() => onInstall(plugin)}
        />
      ))}
    </div>
  );
}
