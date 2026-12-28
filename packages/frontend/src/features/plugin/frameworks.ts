import { DEFAULT_LANGUAGE } from "@genara-io/plugin-sdk/declaration";
import { collectDependencies } from "./dependents";
import { appliesToType, covers, listElementPlugins, pickIcons, type ElementPlugin } from "./elements";
import type { Plugin, PluginIconUrls, PluginManifest } from "./types";

export type FrameworkOption = {
  id: string;
  name: string;
  description: string;
  icons?: PluginIconUrls;
  language?: string;
  toolchain?: string;
  enabled: boolean;
};

type LanguageMeta = { label: string; color: string };

const LANGUAGES: Record<string, LanguageMeta> = {
  typescript: { label: "TypeScript", color: "#3178C6" },
  javascript: { label: "JavaScript", color: "#F7DF1E" },
  python: { label: "Python", color: "#4B8BBE" },
  go: { label: "Go", color: "#00ADD8" },
  java: { label: "Java", color: "#ED8B00" },
  kotlin: { label: "Kotlin", color: "#7F52FF" },
  csharp: { label: "C#", color: "#A179DC" },
  php: { label: "PHP", color: "#777BB4" },
  ruby: { label: "Ruby", color: "#CC342D" },
};

const NEUTRAL_LANGUAGE_COLOR = "#8B929E";

export const readLanguage = (language: string): LanguageMeta =>
  LANGUAGES[language] ?? {
    label: language.charAt(0).toUpperCase() + language.slice(1),
    color: NEUTRAL_LANGUAGE_COLOR,
  };

const isServiceFramework = (manifest: PluginManifest) =>
  manifest.category === "framework" && appliesToType(manifest, "service");

// "oven/bun:1.3.14" → "bun 1.3.14", "python:3.13-slim@sha256:…" → "python 3.13".
export const formatToolchain = (toolchain: { name: string; image?: string }): string => {
  const tag = toolchain.image?.split("@")[0]?.split(":")[1];
  // Keeps the tag up to its first dash: "3.13" from "3.13-slim-trixie", "1.3.14" stays whole.
  const version = tag?.match(/^[^-]+/)?.[0];
  return version ? `${toolchain.name} ${version}` : toolchain.name;
};

const readToolchain = (manifest: PluginManifest): string | undefined => {
  const toolchain = manifest.contributes?.runtime?.toolchain;
  return toolchain ? formatToolchain(toolchain) : undefined;
};

/** Every framework a single service can run on, enabled ones first. */
export const listFrameworks = (plugins: Plugin[]): FrameworkOption[] =>
  plugins
    .filter((plugin) => isServiceFramework(plugin.manifest))
    .map((plugin) => {
      const language = plugin.manifest.contributes?.runtime?.language;
      return {
        id: plugin.manifest.id,
        name: plugin.manifest.displayName ?? plugin.manifest.id,
        description: plugin.manifest.description,
        icons: pickIcons(plugin.manifest),
        language,
        toolchain: readToolchain(plugin.manifest),
        enabled: plugin.installation.enabled,
      };
    })
    .sort((a, b) => Number(b.enabled) - Number(a.enabled));

/** The framework that renders this service, if any. */
export const findServiceFramework = (plugins: Plugin[], serviceId: string): FrameworkOption | undefined => {
  const own = new Set(listElementPlugins(plugins, "service").filter(({ elementIds }) => elementIds.includes(serviceId)).map(({ id }) => id));
  return listFrameworks(plugins).find((framework) => own.has(framework.id));
};

/** What a new service gets without a choice: the framework that would take it by itself, else the first enabled, else the first one. */
export const pickDefaultFramework = (plugins: Plugin[], joining: readonly string[] = []): string | undefined => {
  const frameworks = listFrameworks(plugins);
  return (frameworks.find((framework) => joining.includes(framework.id)) ?? frameworks[0])?.id;
};

// Frameworks a plugin is bound to: it depends on them, or they depend on or extend it.
const collectClaimingFrameworks = (
  manifest: PluginManifest,
  frameworks: PluginManifest[],
  byId: Map<string, PluginManifest>,
): string[] =>
  frameworks
    .filter(
      (framework) =>
        collectDependencies(byId, manifest.id).has(framework.id) ||
        collectDependencies(byId, framework.id).has(manifest.id) ||
        Object.keys(framework.extends ?? {}).includes(manifest.id),
    )
    .map((framework) => framework.id);

// Only a plugin that declares models has a language; the SDK renders those without one as its default.
const readStyleLanguage = (manifest: PluginManifest): string | undefined => {
  const contributes = manifest.contributes;
  if (!contributes?.modelDeclaration && !contributes?.declarationStyles?.length) return undefined;
  return contributes.modelDeclaration?.language ?? DEFAULT_LANGUAGE;
};

/** Whether a plugin works with a framework: one bound to frameworks fits only those, an unbound one fits by its models' language. */
export const buildFrameworkFit = (plugins: Plugin[]) => {
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const frameworkIds = new Set(
    plugins
      .filter((plugin) => plugin.manifest.category === "framework")
      .map((plugin) => plugin.manifest.id),
  );

  return (manifest: PluginManifest, framework: { id: string; language?: string }): boolean => {
    const required = [...collectDependencies(byId, manifest.id)].filter((id) =>
      frameworkIds.has(id),
    );
    if (required.length > 0) return required.includes(framework.id);

    const frameworkManifest = byId.get(framework.id);
    const claimed =
      collectDependencies(byId, framework.id).has(manifest.id) ||
      Object.keys(frameworkManifest?.extends ?? {}).includes(manifest.id);
    if (claimed) return true;

    const language = readStyleLanguage(manifest);
    return language !== undefined && language === framework.language;
  };
};

/** Whether a plugin works on a service of this framework. One that names neither a framework nor a language works on every service. */
const buildServiceFit = (plugins: Plugin[]) => {
  const fitsFramework = buildFrameworkFit(plugins);
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const frameworks = [...byId.values()].filter(isServiceFramework);

  return (manifest: PluginManifest, framework: { id: string; language?: string } | undefined): boolean => {
    if (framework && fitsFramework(manifest, framework)) return true;
    if (readStyleLanguage(manifest) !== undefined || collectClaimingFrameworks(manifest, frameworks, byId).length > 0) return false;
    // A plugin whose package stands in package.json is none for a service that has a go.mod.
    const own = manifest.contributes?.detect?.files;
    const served = byId.get(framework?.id ?? "")?.contributes?.runtime?.detect?.files;
    return !own || !served || own.some((file) => served.includes(file));
  };
};

/** The plugins for services a plugin cannot do without; they run with it. */
export const listRequiredPlugins = (plugins: Plugin[], pluginId: string | undefined): string[] => {
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const required = pluginId ? collectDependencies(byId, pluginId) : new Set<string>();
  return [...byId.values()].filter((manifest) => required.has(manifest.id) && appliesToType(manifest, "service") && !isServiceFramework(manifest)).map(({ id }) => id);
};

export type FrameworkPlugins = {
  // Plugins the user can toggle for a service on this framework.
  pickable: ElementPlugin[];
  // Hard dependencies of the framework: they run with it, never shown as a choice.
  required: string[];
};

/** Splits the plugins for services by what works with the chosen framework. */
export const filterFrameworkPlugins = (plugins: Plugin[], frameworkId: string | undefined): FrameworkPlugins => {
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const framework = listFrameworks(plugins).find(({ id }) => id === frameworkId);
  const required = listRequiredPlugins(plugins, frameworkId);
  const fits = buildServiceFit(plugins);

  return {
    pickable: listElementPlugins(plugins, "service").filter(({ id }) => {
      const manifest = byId.get(id)!;
      return !isServiceFramework(manifest) && !required.includes(id) && fits(manifest, framework);
    }),
    required,
  };
};

/** The plugins a service can still get: those that work with its framework, or a framework while it has none. */
export const listAddablePlugins = (plugins: Plugin[], serviceId: string): ElementPlugin[] => {
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const framework = findServiceFramework(plugins, serviceId);
  const fits = buildServiceFit(plugins);
  return listElementPlugins(plugins, "service").filter((plugin) => {
    const manifest = byId.get(plugin.id)!;
    return !covers(plugin, serviceId) && (isServiceFramework(manifest) ? framework === undefined : fits(manifest, framework));
  });
};
