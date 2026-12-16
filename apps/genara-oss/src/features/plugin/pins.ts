import type { Plugin, PluginManifest } from "./types";

export type PluginPin = { pluginId: string; version: string };

export const buildPinKey = ({ pluginId, version }: PluginPin): string => `${pluginId}@${version}`;

/** Enabled installations pinned to another version than the catalog shows: only their manifest needs a fetch. */
export const listOutdatedPins = (plugins: readonly Plugin[]): PluginPin[] =>
  plugins
    .filter((plugin) => plugin.installation.enabled && plugin.installation.version !== plugin.manifest.version)
    .map((plugin) => ({ pluginId: plugin.manifest.id, version: plugin.installation.version }));

/** The manifest of the version a project runs: the catalog's when they match, else the fetched pin. */
export const pickInstalledManifest = (
  plugin: Plugin,
  pinned: ReadonlyMap<string, PluginManifest>,
): PluginManifest | undefined =>
  plugin.installation.version === plugin.manifest.version
    ? plugin.manifest
    : pinned.get(buildPinKey({ pluginId: plugin.manifest.id, version: plugin.installation.version }));
