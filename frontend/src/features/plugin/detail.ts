import { intlLocale, translate, type MessageKey } from "@/i18n";
import { isInstalled, manifestOptions, manifestRules, ownedPaths } from "./presentation";
import type { Plugin, PluginManifest, PluginOption, PluginVersion, RuleSeverity } from "./types";

export type FeatureItem = {
  id: string;
  title: string;
  description?: string;
  chips: string[];
  status: string;
  optional: boolean;
};

export type FeatureGroup = { id: string; label: string; items: FeatureItem[] };

type PluginKey = MessageKey<"plugin">;

const SEVERITY_STATUS: Record<RuleSeverity, PluginKey> = {
  error: "severity.error",
  warn: "severity.warn",
  off: "severity.off",
};

const optionChips = (option: PluginOption): string[] => {
  switch (option.kind) {
    case "boolean":
      return [];
    case "number":
      return [`${option.min}–${option.max}`];
    case "enum":
      return option.values.map((value) => value.label);
    case "paths":
    case "texts":
      return option.default;
    case "text":
      return option.default ? [option.default] : [];
  }
};

const optionFeature = (option: PluginOption): FeatureItem => {
  const offByDefault = option.kind === "boolean" && !option.default;
  return {
    id: option.key,
    title: option.label,
    description: option.description,
    chips: optionChips(option),
    status: translate(
      "plugin",
      offByDefault ? "severity.off" : option.kind === "boolean" ? "status.on" : "status.configurable",
    ),
    optional: offByDefault,
  };
};

export const featureGroups = (manifest: PluginManifest): FeatureGroup[] => {
  const contributes = manifest.contributes ?? {};
  const paths = ownedPaths(manifest);

  const groups: FeatureGroup[] = [
    {
      id: "files",
      label: translate("plugin", "group.files"),
      items:
        paths.length > 0
          ? [
              {
                id: "owned-paths",
                title: translate("plugin", "files.title"),
                description: translate("plugin", "files.description"),
                chips: paths,
                status: translate("plugin", "status.always"),
                optional: false,
              },
            ]
          : [],
    },
    {
      id: "options",
      label: translate("plugin", "group.options"),
      items: manifestOptions(manifest).map(optionFeature),
    },
    {
      id: "rules",
      label: translate("plugin", "group.rules"),
      items: manifestRules(manifest).map((rule) => ({
        id: rule.id,
        title: rule.label,
        description: rule.description,
        chips: [rule.id],
        status: translate("plugin", SEVERITY_STATUS[rule.default]),
        optional: rule.default === "off",
      })),
    },
    {
      id: "declaration-styles",
      label: translate("plugin", "group.declaration-styles"),
      items: (contributes.declarationStyles ?? []).map((style) => ({
        id: style.id,
        title: style.label,
        description: style.description,
        chips: [style.badge],
        status: "always on",
        optional: false,
      })),
    },
    {
      id: "data-types",
      label: translate("plugin", "group.data-types"),
      items: (contributes.dataTypes ?? []).map((dataType) => ({
        id: dataType.id,
        title: dataType.label,
        description: dataType.description,
        chips: Object.keys(dataType.mappings),
        status: "always on",
        optional: false,
      })),
    },
  ];

  return groups.filter((group) => group.items.length > 0);
};

export const featureCount = (groups: FeatureGroup[]): number =>
  groups.reduce((sum, group) => sum + group.items.length, 0);

export type ProjectAddition = { id: string; label: string; items: string[] };


export const projectAdditions = (manifest: PluginManifest): ProjectAddition[] => {
  const contributes = manifest.contributes ?? {};
  const paths = ownedPaths(manifest);
  const dataTypes = contributes.dataTypes ?? [];
  const styles = contributes.declarationStyles ?? [];
  const rules = manifestRules(manifest);

  const additions: ProjectAddition[] = [
    { id: "files", label: translate("plugin", "adds.files", { count: paths.length }), items: paths },
    {
      id: "data-types",
      label: translate("plugin", "adds.dataTypes", { count: dataTypes.length }),
      items: dataTypes.map((dataType) => dataType.label),
    },
    {
      id: "declaration-styles",
      label: translate("plugin", "adds.styles", { count: styles.length }),
      items: styles.map((style) => style.label),
    },
    {
      id: "rules",
      label: translate("plugin", "adds.rules", { count: rules.length }),
      items: rules.map((rule) => rule.id),
    },
  ];

  return additions.filter((addition) => addition.items.length > 0);
};

export type DependencyState = "in-place" | "comes-along" | "missing";

export type DependencyRow = {
  id: string;
  name: string;
  range: string;
  description?: string;
  state: DependencyState;
};

const rowFor = (id: string, range: string, catalog: Plugin[]): DependencyRow => {
  const found = catalog.find((plugin) => plugin.manifest.id === id);
  if (!found) return { id, name: id, range, state: "missing" };
  return {
    id,
    name: found.manifest.displayName ?? id,
    range,
    description: found.manifest.description,
    state: isInstalled(found) ? "in-place" : "comes-along",
  };
};

export const requiredPlugins = (manifest: PluginManifest, catalog: Plugin[]): DependencyRow[] =>
  Object.entries(manifest.dependencies ?? {}).map(([id, range]) => rowFor(id, range, catalog));

export const optionalPlugins = (manifest: PluginManifest, catalog: Plugin[]): DependencyRow[] =>
  Object.entries(manifest.extends ?? {}).map(([id, range]) => rowFor(id, range, catalog));

export const conflictingPlugins = (manifest: PluginManifest, catalog: Plugin[]): DependencyRow[] =>
  (manifest.conflictsWith ?? []).map((id) => rowFor(id, "", catalog));

export const dependents = (manifest: PluginManifest, catalog: Plugin[]): Plugin[] =>
  catalog.filter((plugin) => Object.hasOwn(plugin.manifest.dependencies ?? {}, manifest.id));

export const vendorPluginCount = (vendor: string, catalog: Plugin[]): number =>
  catalog.filter((plugin) => plugin.manifest.vendor === vendor).length;

export const hasUpdate = (plugin: Plugin): boolean =>
  isInstalled(plugin) && plugin.installation.version !== plugin.manifest.version;

// selectable: an installed plugin can move to this version. A withdrawn (yanked) one stays listed,
// greyed out, and is offered disabled: a pin that already has it keeps it, a new pin may not choose it.
export type ChangelogEntry = {
  version: string;
  publishedAt?: string;
  badges: string[];
  selectable: boolean;
  withdrawn: boolean;
  deprecationNote: string | null;
};

type ChangelogRow = { version: string; publishedAt?: string; yanked: boolean; deprecationNote?: string | null; listed?: boolean };

// Without the version listing the page still shows what the catalog itself knows.
export const changelogEntries = (
  plugin: Plugin,
  versions: PluginVersion[] | undefined,
): ChangelogEntry[] => {
  const { manifest, installation } = plugin;
  const pinned = isInstalled(plugin) ? installation.version : null;
  const listed = versions ?? [];
  const known = new Set(listed.map((entry) => entry.version));
  const missing = [manifest.version, pinned].filter(
    (version, index, all): version is string =>
      version !== null && !known.has(version) && all.indexOf(version) === index,
  );

  const rows: ChangelogRow[] = [
    ...listed.map((entry) => ({ ...entry, listed: true })),
    ...missing.map((version) => ({ version, yanked: false })),
  ];

  return rows.map((entry) => ({
    version: entry.version,
    publishedAt: entry.publishedAt,
    badges: [
      ...(entry.version === manifest.version ? ["latest"] : []),
      ...(entry.version === pinned ? ["installed"] : []),
      ...(entry.yanked ? ["withdrawn"] : entry.deprecationNote ? ["deprecated"] : []),
    ],
    selectable: pinned !== null && entry.listed === true && entry.version !== pinned,
    withdrawn: entry.yanked,
    deprecationNote: entry.deprecationNote ?? null,
  }));
};

// What the plugin page warns about: the pinned version's own state, else a deprecated newest version.
export type VersionNotice = { version: string; withdrawn: boolean; note: string | null };

export const versionNotice = (
  plugin: Plugin,
  versions: PluginVersion[] | undefined,
): VersionNotice | null => {
  if (isInstalled(plugin)) {
    const pinned = versions?.find((entry) => entry.version === plugin.installation.version);
    if (!pinned || (!pinned.yanked && !pinned.deprecationNote)) return null;
    return { version: pinned.version, withdrawn: pinned.yanked, note: pinned.deprecationNote ?? null };
  }
  const note = plugin.manifest.deprecationNote;
  return note ? { version: plugin.manifest.version, withdrawn: false, note } : null;
};

export const releaseDateOf = (
  versions: PluginVersion[] | undefined,
  version: string,
): string | undefined => versions?.find((entry) => entry.version === version)?.publishedAt;

export const firstReleaseOf = (versions: PluginVersion[] | undefined): string | undefined =>
  versions?.map((entry) => entry.publishedAt).sort()[0];

const calendarDay = (date: Date): number =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

export const formatReleaseDate = (iso: string, now: Date = new Date()): string => {
  const date = new Date(iso);
  const text = date.toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const days = Math.round((calendarDay(now) - calendarDay(date)) / 86_400_000);
  const ago =
    days <= 0
      ? translate("plugin", "release.today")
      : days === 1
        ? translate("plugin", "release.yesterday")
        : days < 30
          ? translate("plugin", "release.daysAgo", { count: days })
          : null;
  return ago ? translate("plugin", "release.withAgo", { ago, date: text }) : text;
};

export const formatReleaseMonth = (iso: string): string =>
  new Date(iso).toLocaleDateString(intlLocale(), { month: "long", year: "numeric" });
