import type {
  ExternalToolContribution,
  Plugin,
  JobRuntimeContribution,
  PluginDraft,
  PluginInstallation,
  PluginManifest,
  PluginOption,
  PluginOptionValue,
  PluginRule,
  RuleSeverity,
  UpdatePluginRequest,
} from "./types";
import { resolveScope, type ScopeKind } from "@genara-io/plugin-sdk/declaration";
import { hasMessage, translate, type MessageKey } from "@/i18n";

// v2 makes `category` optional, so "no category" is a bucket of its own, not a blank label.
export const UNCATEGORIZED = "uncategorized";

// Known categories are translated; one a newer plugin brings is shown title-cased.
export const categoryLabel = (category: string | undefined): string => {
  const id = !category ? UNCATEGORIZED : category;
  const key = `category.${id}`;
  if (hasMessage("plugin", key)) return translate("plugin", key as MessageKey<"plugin">);

  return (
    id
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
};

// Every read goes through here: v2 lets each one be absent, and pre-v2 rows lack `contributes` entirely.
export const manifestOptions = (manifest: PluginManifest): PluginOption[] =>
  manifest.contributes?.options ?? [];

export const manifestRules = (manifest: PluginManifest): PluginRule[] =>
  manifest.contributes?.rules ?? [];

export const ownedPaths = (manifest: PluginManifest): string[] => manifest.ownedPaths ?? [];

export const isInstalled = (plugin: Plugin): boolean => plugin.installation.enabled;

export const filterCategory = (plugin: Plugin): string =>
  plugin.manifest.category ?? UNCATEGORIZED;

export const buildPluginFilters = (
  plugins: Plugin[],
  installedCount: number,
): { id: string; label: string; count: number }[] => [
  { id: "all", label: translate("plugin", "filter.all"), count: plugins.length },
  { id: "installed", label: translate("plugin", "filter.installed"), count: installedCount },
  ...[...new Set(plugins.map(filterCategory))].map((category) => ({
    id: category,
    label: categoryLabel(category),
    count: plugins.filter((plugin) => filterCategory(plugin) === category).length,
  })),
];

export const matchesPluginFilter = (plugin: Plugin, filter: string): boolean => {
  if (filter === "all") return true;
  if (filter === "installed") return isInstalled(plugin);
  return filterCategory(plugin) === filter;
};

// Blocks `javascript:`/`data:` URLs in registry rows that predate plugin-service's validation.
export const isHttpUrl = (value: string): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export const defaultOptions = (manifest: PluginManifest): Record<string, PluginOptionValue> =>
  Object.fromEntries(
    manifestOptions(manifest).map((option) => [
      option.key,
      Array.isArray(option.default) ? [...option.default] : option.default,
    ]),
  );

const initialOptions = (manifest: PluginManifest): Record<string, PluginOptionValue> =>
  Object.fromEntries(
    manifestOptions(manifest).flatMap((option) =>
      option.kind === "boolean" && option.initial !== undefined ? [[option.key, option.initial]] : [],
    ),
  );

export const defaultRules = (manifest: PluginManifest): Record<string, RuleSeverity> =>
  Object.fromEntries(manifestRules(manifest).map((rule) => [rule.id, rule.default]));

// Stored `[]` means "every service"; the draft keeps the explicit list so unchecking all stays expressible.
export const expandScope = (serviceIds: string[], allServiceIds: string[]): string[] =>
  serviceIds.length === 0 ? [...allServiceIds] : serviceIds.filter((id) => allServiceIds.includes(id));

export const draftFrom = (plugin: Plugin, allServiceIds: string[]): PluginDraft => ({
  options: {
    ...defaultOptions(plugin.manifest),
    // Without a date there is no installation yet, not even a disabled one.
    ...(plugin.installation.updatedAt === null ? initialOptions(plugin.manifest) : {}),
    ...plugin.installation.config.options,
  },
  rules: { ...defaultRules(plugin.manifest), ...plugin.installation.config.rules },
  serviceIds: expandScope(plugin.installation.serviceIds, allServiceIds),
  cronJobIds: plugin.installation.cronJobIds ?? [],
  toolIds: plugin.installation.toolIds ?? [],
  databaseIds: plugin.installation.databaseIds ?? [],
  serviceOptions: Object.fromEntries(
    Object.entries(plugin.installation.serviceConfig ?? {}).map(([serviceId, override]) => [
      serviceId,
      { ...override.options },
    ]),
  ),
});

const sameOverride = (
  a: Record<string, PluginOptionValue>,
  b: Record<string, PluginOptionValue>,
): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, value]) => key in b && sameOptionValue(value, b[key]));

// The backend replaces a service's whole override, so a changed service is sent complete; stored rules ride along.
export const serviceConfigPatch = (
  draft: PluginDraft,
  installation: PluginInstallation,
): NonNullable<UpdatePluginRequest["serviceConfig"]> => {
  const stored = installation.serviceConfig ?? {};
  const serviceIds = new Set([...Object.keys(stored), ...Object.keys(draft.serviceOptions)]);
  const patch: NonNullable<UpdatePluginRequest["serviceConfig"]> = {};
  for (const serviceId of serviceIds) {
    const options = draft.serviceOptions[serviceId] ?? {};
    if (sameOverride(options, stored[serviceId]?.options ?? {})) continue;
    const rules = stored[serviceId]?.rules ?? {};
    patch[serviceId] = {
      ...(Object.keys(options).length > 0 ? { options } : {}),
      ...(Object.keys(rules).length > 0 ? { rules } : {}),
    };
  }
  return patch;
};

// Drops unpicked format variants; the deciding option is the enum whose values are all declared paths.
export const activePaths = (
  manifest: PluginManifest,
  options: Record<string, PluginOptionValue>,
): string[] => {
  const paths = ownedPaths(manifest);
  const declared = new Set(paths);
  const option = manifestOptions(manifest).find(
    (entry) =>
      entry.kind === "enum" &&
      entry.values.length > 1 &&
      entry.values.every((value) => declared.has(value.value)),
  );

  if (!option || option.kind !== "enum") return paths;

  const chosen = String(options[option.key] ?? option.default);
  const formats = new Set(option.values.map((value) => value.value));

  return paths.filter((path) => path === chosen || !formats.has(path));
};

export const activeRuleCount = (rules: Record<string, RuleSeverity>): number =>
  Object.values(rules).filter((severity) => severity !== "off").length;

// A list of texts, not the service groups an option of kind serviceGroups holds.
export const isTextList = (value: PluginOptionValue | undefined): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

export const readPaths = (
  options: Record<string, PluginOptionValue>,
  key: string,
): string[] => {
  const value = options[key];
  return isTextList(value) ? value : [];
};

export const optionValue = (
  options: Record<string, PluginOptionValue>,
  option: PluginOption,
): PluginOptionValue => options[option.key] ?? option.default;

export const scopeLabel = (serviceIds: string[], totalServices: number): string => {
  if (serviceIds.length === 0 || serviceIds.length === totalServices) {
    return translate("plugin", "scope.all");
  }
  if (serviceIds.length === 1) return translate("plugin", "scope.one");
  return translate("plugin", "scope.some", { count: serviceIds.length, total: totalServices });
};

export const sameOptionValue = (
  left: PluginOptionValue | undefined,
  right: PluginOptionValue | undefined,
): boolean => {
  if (Array.isArray(left) || Array.isArray(right)) {
    const a = Array.isArray(left) ? left : [];
    const b = Array.isArray(right) ? right : [];
    return a.length === b.length && a.every((entry, index) => entry === b[index]);
  }
  return left === right;
};

const sameScope = (left: string[], right: string[]): boolean =>
  left.length === right.length && [...left].sort().every((id, i) => id === [...right].sort()[i]);

// Only what the user actually changed is sent, so a stale field cannot overwrite a newer one.
export const draftPatch = (
  draft: PluginDraft,
  installation: PluginInstallation,
  allServiceIds: string[],
): UpdatePluginRequest => {
  const options = Object.fromEntries(
    Object.entries(draft.options).filter(
      ([key, value]) => !sameOptionValue(value, installation.config.options[key]),
    ),
  );

  const rules = Object.fromEntries(
    Object.entries(draft.rules).filter(
      ([id, severity]) => severity !== installation.config.rules[id],
    ),
  );

  const patch: UpdatePluginRequest = {};

  if (Object.keys(options).length > 0 || Object.keys(rules).length > 0) {
    patch.config = {
      ...(Object.keys(options).length > 0 ? { options } : {}),
      ...(Object.keys(rules).length > 0 ? { rules } : {}),
    };
  }

  const storedScope = expandScope(installation.serviceIds, allServiceIds);
  if (!sameScope(draft.serviceIds, storedScope)) {
    // A full selection goes back as "all", so a service added later is covered too.
    patch.serviceIds =
      draft.serviceIds.length === allServiceIds.length && allServiceIds.length > 0
        ? []
        : draft.serviceIds;
  }

  // No wildcard: an empty selection goes out as [] and means no job.
  if (!sameScope(draft.cronJobIds, installation.cronJobIds ?? [])) patch.cronJobIds = draft.cronJobIds;
  if (!sameScope(draft.toolIds, installation.toolIds ?? [])) patch.toolIds = draft.toolIds;
  // Empty means every database of the kind the plugin serves.
  if (!sameScope(draft.databaseIds, installation.databaseIds ?? [])) patch.databaseIds = draft.databaseIds;

  const serviceConfig = serviceConfigPatch(draft, installation);
  if (Object.keys(serviceConfig).length > 0) patch.serviceConfig = serviceConfig;

  return patch;
};

export const hasDraftChanges = (
  draft: PluginDraft,
  installation: PluginInstallation,
  allServiceIds: string[],
): boolean => Object.keys(draftPatch(draft, installation, allServiceIds)).length > 0;

// The manifest's way of running a job; one entry is all the drawer shows.
export const findJobRuntime = (manifest: PluginManifest): JobRuntimeContribution | undefined =>
  manifest.contributes?.jobRuntimes?.[0];

// The tool a plugin is for; one entry is all the drawer shows.
export const findExternalTool = (manifest: PluginManifest): ExternalToolContribution | undefined =>
  manifest.contributes?.externalTool;

export const toggleJob = (selected: string[], jobId: string, allJobIds: string[]): string[] =>
  selected.includes(jobId)
    ? selected.filter((id) => id !== jobId)
    : allJobIds.filter((id) => id === jobId || selected.includes(id));

// The selections the drawer offers: the manifest's own `scope`, else derived like the registry does (a pre-v2 row is a service plugin).
export const scopeOf = (manifest: PluginManifest): ScopeKind[] =>
  resolveScope({
    scope: manifest.scope,
    target: manifest.target ?? "service",
    contributes: (manifest.contributes ?? {}) as Parameters<typeof resolveScope>[0]["contributes"],
  });

/** Runs per service: an old service plugin, or a project plugin whose scope names services (genara/nestjs 0.7.0). */
export const appliesToServices = (manifest: PluginManifest): boolean =>
  scopeOf(manifest).includes("service");
