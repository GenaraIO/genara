import type {
  ExternalToolContribution,
  Plugin,
  JobRuntimeContribution,
  PluginConfig,
  PluginDraft,
  PluginElement,
  PluginInstallation,
  PluginManifest,
  PluginOption,
  PluginOptionValue,
  PluginRule,
  RuleSeverity,
  UpdatePluginRequest,
} from "./types";
import { formatElement } from "@genara-io/plugin-sdk/element-rules";
import { LISTED_TYPES, appliesToType, listElementIds } from "./elements";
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

// The settings an element sets differently; a field carries its type there, which is no setting.
const readElementConfig = (element: PluginElement | undefined): Partial<PluginConfig> => (element && element.type !== "field" ? (element.config ?? {}) : {});

export const draftFrom = (plugin: Plugin): PluginDraft => ({
  options: {
    ...defaultOptions(plugin.manifest),
    // Without a date there is no installation yet.
    ...(plugin.installation.updatedAt === null ? initialOptions(plugin.manifest) : {}),
    ...plugin.installation.config.options,
  },
  rules: { ...defaultRules(plugin.manifest), ...plugin.installation.config.rules },
  elements: null,
  serviceOptions: Object.fromEntries(
    plugin.installation.appliesTo.filter(({ type }) => type === "service").map((element) => [element.id, { ...readElementConfig(element).options }]),
  ),
});

const sameOverride = (
  a: Record<string, PluginOptionValue>,
  b: Record<string, PluginOptionValue>,
): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, value]) => key in b && sameOptionValue(value, b[key]));

// The settings of a service whose options changed, stored rules along; `{}` clears them, undefined leaves them as they are.
const pickChangedConfig = (draft: PluginDraft, stored: PluginElement | undefined, serviceId: string): Partial<PluginConfig> | undefined => {
  const { options: storedOptions = {}, rules = {} } = readElementConfig(stored);
  const options = draft.serviceOptions[serviceId] ?? {};
  if (sameOverride(options, storedOptions)) return undefined;
  return { ...(Object.keys(options).length > 0 ? { options } : {}), ...(Object.keys(rules).length > 0 ? { rules } : {}) };
};

const sameElements = (left: readonly PluginElement[], right: readonly PluginElement[]): boolean => {
  const keys = new Set(right.map(formatElement));
  return left.length === right.length && left.every((element) => keys.has(formatElement(element)));
};

/** The new list of elements, or undefined when nothing about them changed. An element keeps the settings the list does not name. */
export function buildElementsPatch(draft: PluginDraft, installation: PluginInstallation, base: readonly PluginElement[]): UpdatePluginRequest["appliesTo"] {
  const stored = new Map(installation.appliesTo.map((element) => [formatElement(element), element]));
  const chosen = draft.elements ?? base;
  const elements = chosen.map((element): PluginElement => {
    if (element.type === "field") return element;
    const config = element.type === "service" ? pickChangedConfig(draft, stored.get(formatElement(element)), element.id) : undefined;
    return { type: element.type, id: element.id, ...(config ? { config } : {}) };
  });
  const configured = elements.some((element) => element.type !== "field" && element.config !== undefined);
  return configured || !sameElements(chosen, base) ? elements : undefined;
}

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

/** Where an installed plugin works, in one line: its services as a share of all, every other type as a count. */
export const formatReach = ({ manifest, installation }: Plugin, totalServices: number): string => {
  const types = LISTED_TYPES.filter((type) => appliesToType(manifest, type));
  if (types.length === 0) return translate("plugin", "reach.project");
  const parts = types.flatMap((type) => {
    const count = listElementIds(installation, type).length;
    if (count === 0) return [];
    if (type === "service" && count === totalServices) return [translate("plugin", "reach.allServices")];
    if (type === "service") return [translate("plugin", "reach.services", { count, total: totalServices })];
    return [translate("plugin", `reach.${type}`, { count })];
  });
  return parts.length > 0 ? parts.join(" · ") : translate("plugin", "reach.nowhere");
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

// Only what the user actually changed is sent, so a stale field cannot overwrite a newer one.
export const draftPatch = (
  draft: PluginDraft,
  installation: PluginInstallation,
  base: readonly PluginElement[],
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

  const appliesTo = buildElementsPatch(draft, installation, base);
  if (appliesTo) patch.appliesTo = appliesTo;

  return patch;
};

export const hasDraftChanges = (
  draft: PluginDraft,
  installation: PluginInstallation,
  base: readonly PluginElement[],
): boolean => Object.keys(draftPatch(draft, installation, base)).length > 0;

// The manifest's way of running a job; one entry is all the drawer shows.
export const findJobRuntime = (manifest: PluginManifest): JobRuntimeContribution | undefined =>
  manifest.contributes?.jobRuntimes?.[0];

// The tool a plugin is for; one entry is all the drawer shows.
export const findExternalTool = (manifest: PluginManifest): ExternalToolContribution | undefined =>
  manifest.contributes?.externalTool;
