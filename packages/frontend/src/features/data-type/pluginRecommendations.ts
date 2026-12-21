import {
  buildFrameworkFit,
  findServiceFramework,
  isInstalled,
  listFrameworks,
  pickDefaultFramework,
  pickIcons,
  type FrameworkOption,
  type Plugin,
  type PluginIconUrls,
  type PluginManifest,
} from "@/features/plugin";

export type RecommendedPlugin = {
  id: string;
  name: string;
  description: string;
  icons?: PluginIconUrls;
  adds: { styles: string[]; fieldTypes: string[]; rules: number };
  state: "inUse" | "installed" | "available";
};

export type PluginRecommendationGroup =
  | { kind: "project"; plugins: RecommendedPlugin[] }
  | {
      kind: "framework";
      frameworkId: string;
      frameworkName: string;
      language?: string;
      plugins: RecommendedPlugin[];
      more: RecommendedPlugin[];
    };

export type ProjectFramework = {
  id: string;
  name: string;
  language?: string;
  // 0 when no service runs on it and it stands in as the project's default.
  serviceCount: number;
};

type CurrentStyle = { style: string; pluginId?: string };

const DEFAULT_PER_FRAMEWORK = 2;

// The catalog serves it (the preview reads it), but PluginContributes does not declare it yet.
const countRules = (manifest: PluginManifest): number => {
  const contributes = manifest.contributes as
    { constraintMappings?: Record<string, unknown> } | undefined;
  return Object.keys(contributes?.constraintMappings ?? {}).length;
};

const summarizeAdds = (manifest: PluginManifest): RecommendedPlugin["adds"] => ({
  styles: (manifest.contributes?.declarationStyles ?? []).map((style) => style.label),
  fieldTypes: (manifest.contributes?.dataTypes ?? []).map((type) => type.label),
  rules: countRules(manifest),
});

const addsToDataTypes = (adds: RecommendedPlugin["adds"]): boolean =>
  adds.styles.length > 0 || adds.fieldTypes.length > 0 || adds.rules > 0;

// "NestJS Service" → "NestJS": the group label already says what it is for.
const shortenFrameworkName = (name: string): string =>
  // Drops one trailing word "Service" (any case) and the space before it.
  name.replace(/\s+service$/i, "") || name;

// "In use" means this type: its declaration style or one of its fields' types comes from the plugin.
const isInUse = (
  manifest: PluginManifest,
  currentStyle: CurrentStyle | undefined,
  fieldTypePlugins: string[],
) => {
  if (fieldTypePlugins.includes(manifest.id)) return true;
  if (!currentStyle) return false;
  if (currentStyle.pluginId) return currentStyle.pluginId === manifest.id;
  return (manifest.contributes?.declarationStyles ?? []).some(
    (style) => style.id === currentStyle.style,
  );
};

const STATE_ORDER: Record<RecommendedPlugin["state"], number> = {
  inUse: 0,
  installed: 1,
  available: 2,
};

const rankAdds = (adds: RecommendedPlugin["adds"]): number => {
  if (adds.styles.length > 0) return 0;
  return adds.fieldTypes.length > 0 ? 1 : 2;
};

type Ranked = { plugin: RecommendedPlugin; verified: boolean };

const compareRanked = (a: Ranked, b: Ranked): number =>
  STATE_ORDER[a.plugin.state] - STATE_ORDER[b.plugin.state] ||
  rankAdds(a.plugin.adds) - rankAdds(b.plugin.adds) ||
  Number(b.verified) - Number(a.verified) ||
  a.plugin.name.localeCompare(b.plugin.name);

const sortRecommendations = (entries: Ranked[]): RecommendedPlugin[] =>
  [...entries].sort(compareRanked).map((entry) => entry.plugin);

const toProjectFramework = (
  framework: FrameworkOption,
  serviceCount: number,
): ProjectFramework => ({
  id: framework.id,
  name: shortenFrameworkName(framework.name),
  language: framework.language,
  serviceCount,
});

/** The frameworks the project's services run on, most used first; else the project's default one. */
export function listProjectFrameworks(
  plugins: Plugin[],
  services: { id: string }[],
): ProjectFramework[] {
  const counts = new Map<string, { framework: FrameworkOption; count: number }>();
  for (const service of services) {
    const framework = findServiceFramework(plugins, service.id);
    if (!framework) continue;
    const entry = counts.get(framework.id) ?? { framework, count: 0 };
    counts.set(framework.id, { ...entry, count: entry.count + 1 });
  }
  if (counts.size > 0) {
    return [...counts.values()]
      .sort((a, b) => b.count - a.count)
      .map(({ framework, count }) => toProjectFramework(framework, count));
  }

  const defaultId = pickDefaultFramework(plugins);
  const fallback = listFrameworks(plugins).find((framework) => framework.id === defaultId);
  return fallback ? [toProjectFramework(fallback, 0)] : [];
}

/** Plugins that add to data types: the installed ones, then per framework of the project the ones worth adding. */
export function buildPluginRecommendations(input: {
  plugins: Plugin[];
  services: { id: string }[];
  currentStyle?: CurrentStyle;
  perFramework?: number;
  /** Plugins that own the field types this type uses. */
  fieldTypePlugins?: string[];
}): PluginRecommendationGroup[] {
  const { plugins, services, currentStyle, fieldTypePlugins = [] } = input;
  const perFramework = Math.max(0, input.perFramework ?? DEFAULT_PER_FRAMEWORK);
  const candidates = plugins
    .map((plugin) => ({ plugin, adds: summarizeAdds(plugin.manifest) }))
    .filter(({ adds }) => addsToDataTypes(adds));

  const toRanked = (plugin: Plugin, adds: RecommendedPlugin["adds"]): Ranked => {
    const installed = isInstalled(plugin);
    const inUse = installed && isInUse(plugin.manifest, currentStyle, fieldTypePlugins);
    return {
      verified: Boolean(plugin.manifest.verified),
      plugin: {
        id: plugin.manifest.id,
        name: plugin.manifest.displayName ?? plugin.manifest.id,
        description: plugin.manifest.description,
        icons: pickIcons(plugin.manifest),
        adds,
        state: inUse ? "inUse" : installed ? "installed" : "available",
      },
    };
  };

  const groups: PluginRecommendationGroup[] = [];
  const installed = candidates.filter(({ plugin }) => isInstalled(plugin));
  if (installed.length > 0) {
    groups.push({
      kind: "project",
      plugins: sortRecommendations(installed.map(({ plugin, adds }) => toRanked(plugin, adds))),
    });
  }

  const fitsFramework = buildFrameworkFit(plugins);
  // Deprecated versions are not recommended; each plugin shows under the first framework it fits.
  const available = candidates.filter(
    ({ plugin }) => !isInstalled(plugin) && !plugin.manifest.deprecationNote,
  );
  const placed = new Set<string>();

  for (const framework of listProjectFrameworks(plugins, services)) {
    const fitting = available.filter(
      ({ plugin }) => !placed.has(plugin.manifest.id) && fitsFramework(plugin.manifest, framework),
    );
    if (fitting.length === 0) continue;
    fitting.forEach(({ plugin }) => placed.add(plugin.manifest.id));
    const ranked = sortRecommendations(fitting.map(({ plugin, adds }) => toRanked(plugin, adds)));
    groups.push({
      kind: "framework",
      frameworkId: framework.id,
      frameworkName: framework.name,
      language: framework.language,
      plugins: ranked.slice(0, perFramework),
      more: ranked.slice(perFramework),
    });
  }

  return groups;
}
