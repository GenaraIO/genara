import type { DeclarationContributor } from "@genara-io/plugin-sdk/declaration";
import { pickInstalledManifest } from "./pins";
import { isInstalled } from "./presentation";
import type {
  ContributedDataType,
  ContributedDeclarationStyle,
  Plugin,
  PluginManifest,
} from "./types";

// Only installed plugins contribute — removing one takes its styles with it.
export const collectDeclarationStyles = (plugins: Plugin[]): ContributedDeclarationStyle[] =>
  plugins.filter(isInstalled).flatMap((plugin) =>
    (plugin.manifest.contributes?.declarationStyles ?? []).map((style) => ({
      ...style,
      pluginId: plugin.manifest.id,
      pluginName: plugin.manifest.displayName ?? plugin.manifest.id,
    })),
  );

// Structurally typed, not `DataTypeResponse`: this slice must not depend on the data-type one.
export const dataTypesUsingPluginStyles = (
  manifest: PluginManifest,
  dataTypes: { name: string; declarationStyle?: string | null }[],
): string[] => {
  const owned = new Set(
    (manifest.contributes?.declarationStyles ?? []).map((style) => style.id),
  );

  return dataTypes
    .filter((dataType) => dataType.declarationStyle && owned.has(dataType.declarationStyle))
    .map((dataType) => dataType.name);
};

export const collectDataTypes = (plugins: Plugin[]): ContributedDataType[] =>
  plugins.filter(isInstalled).flatMap((plugin) =>
    (plugin.manifest.contributes?.dataTypes ?? []).map((dataType) => ({
      ...dataType,
      pluginId: plugin.manifest.id,
      pluginName: plugin.manifest.displayName ?? plugin.manifest.id,
    })),
  );

// Whole manifests: they carry both the model declarations and the type vocabulary the preview needs.
export const declarationContributors = (plugins: Plugin[]): DeclarationContributor[] =>
  plugins.filter(isInstalled).map((plugin) => plugin.manifest);

/**
 * The manifests of the versions the project runs, so the preview matches the export. A pin not loaded
 * yet reads as the catalog's; the id stays the catalog's, which the styles are keyed by.
 */
export const collectInstalledContributors = (
  plugins: Plugin[],
  pinned: ReadonlyMap<string, PluginManifest> | undefined,
): DeclarationContributor[] =>
  plugins.filter(isInstalled).map((plugin) => {
    const manifest = pinned && pickInstalledManifest(plugin, pinned);
    return manifest ? { ...manifest, id: plugin.manifest.id } : plugin.manifest;
  });
