import type { Plugin } from "./types";

// Every enabled plugin that stops working once this one is off: directly, or through another such plugin.
export function enabledDependentsOf(catalog: Plugin[], pluginId: string): Plugin[] {
  const enabled = catalog.filter((plugin) => plugin.installation.enabled && plugin.manifest.id !== pluginId);
  const found = new Map<string, Plugin>();
  const pending = [pluginId];
  while (pending.length > 0) {
    const lost = pending.pop()!;
    for (const plugin of enabled) {
      if (found.has(plugin.manifest.id) || !(lost in (plugin.manifest.dependencies ?? {}))) continue;
      found.set(plugin.manifest.id, plugin);
      pending.push(plugin.manifest.id);
    }
  }
  return [...found.values()].sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
}
