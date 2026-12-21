import { appliesToServices } from "./presentation";
import type { Plugin, PluginIconUrls } from "./types";

export type ServiceScopePlugin = {
  id: string;
  name: string;
  description: string;
  icons?: PluginIconUrls;
  // The installation carries no service ids, so it already covers every service — new ones too.
  appliesToAll: boolean;
  serviceIds: string[];
};

/** The pictures of a manifest, for the views that keep only a few of its fields. */
export const pickIcons = ({ iconUrl, iconDarkUrl }: PluginIconUrls): PluginIconUrls => ({ iconUrl, iconDarkUrl });

// Project-target and disabled plugins are nothing a single service can opt in or out of.
export const servicePlugins = (plugins: Plugin[]): ServiceScopePlugin[] =>
  plugins
    .filter((plugin) => appliesToServices(plugin.manifest) && plugin.installation.enabled)
    .map((plugin) => ({
      id: plugin.manifest.id,
      name: plugin.manifest.displayName ?? plugin.manifest.id,
      description: plugin.manifest.description,
      icons: pickIcons(plugin.manifest),
      appliesToAll: plugin.installation.serviceIds.length === 0,
      serviceIds: plugin.installation.serviceIds,
    }));

export const covers = (plugin: ServiceScopePlugin, serviceId?: string): boolean =>
  plugin.appliesToAll || (serviceId !== undefined && plugin.serviceIds.includes(serviceId));

/** Which plugins run on this service — without an id (a service being created), the project-wide ones. */
export const currentSelection = (plugins: ServiceScopePlugin[], serviceId?: string): string[] =>
  plugins.filter((plugin) => covers(plugin, serviceId)).map((plugin) => plugin.id);

// Empty means "every service", so emptying the list would turn the plugin on everywhere, not off here.
export const canDeselect = (plugin: ServiceScopePlugin, otherServiceIds: string[]): boolean =>
  plugin.appliesToAll ? otherServiceIds.length > 0 : plugin.serviceIds.length > 1;

export type ScopeUpdate = { pluginId: string; serviceIds: string[] };
export type ScopePlan = { updates: ScopeUpdate[]; blocked: string[] };

// `blocked`: deselections the model cannot express; the picker locks those, so non-empty = mismatch.
export const scopeUpdates = (args: {
  plugins: ServiceScopePlugin[];
  selected: string[];
  serviceId: string;
  otherServiceIds: string[];
}): ScopePlan => {
  const { plugins, selected, serviceId, otherServiceIds } = args;
  const updates: ScopeUpdate[] = [];
  const blocked: string[] = [];

  for (const plugin of plugins) {
    const wanted = selected.includes(plugin.id);
    if (wanted === covers(plugin, serviceId)) continue;

    if (!wanted && !canDeselect(plugin, otherServiceIds)) {
      blocked.push(plugin.id);
      continue;
    }

    updates.push({
      pluginId: plugin.id,
      serviceIds: wanted
        ? [...plugin.serviceIds, serviceId]
        : // Spelling out the others keeps them exactly as they are; only this service drops out.
          plugin.appliesToAll
          ? otherServiceIds
          : plugin.serviceIds.filter((id) => id !== serviceId),
    });
  }

  return { updates, blocked };
};
