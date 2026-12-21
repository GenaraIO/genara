import { DEFAULT_LANGUAGE } from "@genara-io/plugin-sdk/declaration";
import { appliesToServices } from "./presentation";
import { covers, pickIcons, servicePlugins, type ServiceScopePlugin } from "./serviceScope";
import type { Plugin, PluginIconUrls, PluginManifest } from "./types";

export type FrameworkOption = {
  id: string;
  name: string;
  description: string;
  icons?: PluginIconUrls;
  language?: string;
  toolchain?: string;
  // Not enabled in the project: shown, but picked on the Plugins page first.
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
  manifest.category === "framework" && appliesToServices(manifest);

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

/** The enabled framework that renders this service, if any. */
export const findServiceFramework = (
  plugins: Plugin[],
  serviceId: string,
): FrameworkOption | undefined => {
  const scoped = servicePlugins(plugins);
  const covering = listFrameworks(plugins).filter((framework) => {
    const plugin = scoped.find((candidate) => candidate.id === framework.id);
    return plugin !== undefined && covers(plugin, serviceId);
  });
  // A framework named for this service wins over a project-wide one; the catalog order decided before.
  return (
    covering.find((framework) => scoped.find((candidate) => candidate.id === framework.id)?.serviceIds.includes(serviceId)) ??
    covering[0]
  );
};

/** What a new service gets without a choice: the project-wide framework, else the first enabled, else the first one. */
export const pickDefaultFramework = (plugins: Plugin[]): string | undefined => {
  const scoped = servicePlugins(plugins);
  const frameworks = listFrameworks(plugins);
  const projectWide = frameworks.find(
    (framework) => scoped.find((p) => p.id === framework.id)?.appliesToAll,
  );
  return (projectWide ?? frameworks[0])?.id;
};

/** Every plugin `rootId` needs, directly or through another one. */
export const collectDependencies = (byId: Map<string, PluginManifest>, rootId: string): Set<string> => {
  const seen = new Set<string>();
  const pending = Object.keys(byId.get(rootId)?.dependencies ?? {});
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    pending.push(...Object.keys(byId.get(id)?.dependencies ?? {}));
  }
  return seen;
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

export type FrameworkPlugins = {
  // Plugins the user can toggle for a service on this framework.
  pickable: ServiceScopePlugin[];
  // Hard dependencies of the framework: they run with it, never shown as a choice.
  required: string[];
};

/** Splits the enabled per-service plugins by what works with the chosen framework. */
export const filterFrameworkPlugins = (
  plugins: Plugin[],
  frameworkId: string | undefined,
): FrameworkPlugins => {
  const catalog = plugins.map((plugin) => plugin.manifest);
  const byId = new Map(catalog.map((manifest) => [manifest.id, manifest]));
  const frameworks = catalog.filter(isServiceFramework);
  const required = frameworkId ? collectDependencies(byId, frameworkId) : new Set<string>();
  const scoped = servicePlugins(plugins).filter(
    (plugin) => !frameworks.some((f) => f.id === plugin.id),
  );

  return {
    pickable: scoped.filter((plugin) => {
      if (required.has(plugin.id)) return false;
      const claims = collectClaimingFrameworks(byId.get(plugin.id)!, frameworks, byId);
      return claims.length === 0 || (frameworkId !== undefined && claims.includes(frameworkId));
    }),
    required: scoped.filter((plugin) => required.has(plugin.id)).map((plugin) => plugin.id),
  };
};
